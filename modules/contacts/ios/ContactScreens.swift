import Contacts
import ContactsUI
import CrosstiveRuntime
import SwiftUI
import UIKit

/// The system's own contact screens, one at a time.
@MainActor
enum ContactScreens {
    /// The answer of the screen that is open.
    private static weak var open: AnyObject?

    static func pick() async throws(ContactsError) -> Contact? {
        try await show(closed: nil) { answer in
            let picker = CNContactPickerViewController()
            let delegate = PickerDelegate(answer)
            picker.delegate = delegate
            return (picker, delegate)
        }
    }

    static func create(_ details: ContactDetails) async throws(ContactsError) -> Bool {
        try await show(closed: false) { answer in
            let contact = CNMutableContact()
            ContactFields.write(details, to: contact)
            let form = CNContactViewController(forNewContact: contact)
            // Without a store the form has no way to save.
            form.contactStore = ContactStore.shared
            let delegate = FormDelegate(answer)
            form.delegate = delegate
            // A swipe would drop what the user typed; the form has Cancel.
            form.isModalInPresentation = true
            return (UINavigationController(rootViewController: form), delegate)
        }
    }

    /// The IDs of the contacts the user added to those the app may read.
    @available(iOS 18, *)
    static func chooseShared() async throws(ContactsError) -> [String] {
        try await show(closed: []) { answer in
            // The picker exists for SwiftUI only, so an empty view shows it.
            let screen = UIHostingController(rootView: AccessPicker())
            screen.rootView.closed = { [weak screen] added in
                answer.value = added
                // The screen's own `dismiss` would only close the picker above it.
                guard let host = screen?.presentingViewController else { return answer.give() }
                host.dismiss(animated: true) { answer.give() }
            }
            screen.view.backgroundColor = .clear
            screen.modalPresentationStyle = .overFullScreen
            screen.modalTransitionStyle = .crossDissolve
            return (screen, answer)
        }
    }

    /// Presents what `make` builds and waits for its answer. `closed` is the answer of a screen
    /// that goes away without one.
    private static func show<T: Sendable>(
        closed: T, _ make: (Answer<T>) -> (UIViewController, AnyObject)
    ) async throws(ContactsError) -> T {
        guard let host = await AppScreen.ready(), open == nil else { throw .busy }
        let answered: T? = await withCheckedContinuation { continuation in
            let answer = Answer(closed: closed) { continuation.resume(returning: $0) }
            let (screen, delegate) = make(answer)
            screen.presentationController?.delegate =
                delegate as? any UIAdaptivePresentationControllerDelegate
            // Both keep their delegate weakly, so the screen owns it and frees it with itself.
            objc_setAssociatedObject(screen, &owned, delegate, .OBJC_ASSOCIATION_RETAIN)
            open = answer
            // `host.presentedViewController` tells nothing here: iOS presents such a screen only
            // after its content loads.
            host.present(screen, animated: true) { [weak answer] in answer?.isShown = true }
        }
        open = nil
        guard let answered else { throw .busy }
        return answered
    }
}

/// The user's answer, given once, or `nil` when the screen never opened. UIKit lets a screen go
/// with no delegate call when it refuses to present it, and when the app dismisses it from code, so
/// an answer that is let go replies as well.
private final class Answer<T> {
    /// Set once the screen is showing.
    var isShown = false
    /// What the screen ends with.
    var value: T
    private var reply: ((T?) -> Void)?

    init(closed: T, _ reply: @escaping (T?) -> Void) {
        value = closed
        self.reply = reply
    }

    func give() {
        reply?(value)
        reply = nil
    }

    deinit { reply?(isShown ? value : nil) }
}

@available(iOS 18, *)
private struct AccessPicker: View {
    /// Gets the IDs of the added contacts once the picker closes.
    var closed: @MainActor ([String]) -> Void = { _ in }
    @State private var isOpen = false

    var body: some View {
        Color.clear
            .onAppear { isOpen = true }
            // The picker calls back on a background thread.
            .contactAccessPicker(isPresented: $isOpen) { @Sendable [closed] added in
                Task { @MainActor in closed(added) }
            }
    }
}

private final class PickerDelegate: NSObject, @MainActor CNContactPickerDelegate,
    UIAdaptivePresentationControllerDelegate
{
    private let answer: Answer<Contact?>

    init(_ answer: Answer<Contact?>) { self.answer = answer }

    func contactPicker(_ picker: CNContactPickerViewController, didSelect contact: CNContact) {
        answer.value = ContactFields.read(contact)
        giveOnceGone(picker)
    }

    func contactPickerDidCancel(_ picker: CNContactPickerViewController) { giveOnceGone(picker) }

    /// The picker closes itself and does not tell when. The answer waits for it, so the next screen
    /// finds this one gone.
    private func giveOnceGone(_ picker: UIViewController) {
        Task {
            while picker.presentingViewController != nil {
                try? await Task.sleep(nanoseconds: 50_000_000)
            }
            answer.give()
        }
    }

    func presentationControllerDidDismiss(_: UIPresentationController) { answer.give() }
}

private final class FormDelegate: NSObject, @MainActor CNContactViewControllerDelegate,
    UIAdaptivePresentationControllerDelegate
{
    private let answer: Answer<Bool>

    init(_ answer: Answer<Bool>) { self.answer = answer }

    func contactViewController(
        _ form: CNContactViewController, didCompleteWith contact: CNContact?
    ) {
        answer.value = contact != nil
        // The form leaves closing to its delegate. The answer waits for it, so the next screen
        // finds this one gone.
        form.dismiss(animated: true) { [answer] in answer.give() }
    }

    func presentationControllerDidDismiss(_: UIPresentationController) { answer.give() }
}

/// The key under which a screen owns its delegate.
@MainActor private var owned: UInt8 = 0
