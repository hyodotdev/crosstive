import CrosstiveRuntime
import EventKit
import EventKitUI
import UIKit

/// The system's own form for a new event, one at a time.
@MainActor
enum EventScreen {
    /// The answer of the form that is open.
    private static weak var open: Answer?

    /// From iOS 17 the form runs outside the app, which needs no access for it.
    static func create(
        _ details: EventDetails, _ plan: EventPlan, _ link: URL?
    ) async throws(CalendarError) -> Bool {
        guard let host = await AppScreen.ready(), open == nil else { throw .busy }
        // An event belongs to the store it is made in, and this one stays on the main thread.
        let store = EKEventStore()
        let event = EKEvent(eventStore: store)
        EventFields.write(details, plan, link, to: event)
        // Without access the app cannot name a calendar, and the form offers the default one.
        if let id = details.calendarId,
            let calendar = store.calendar(withIdentifier: id), calendar.allowsContentModifications
        {
            event.calendar = calendar
        }
        let saved: Bool? = await withCheckedContinuation { continuation in
            let answer = Answer { continuation.resume(returning: $0) }
            let form = EKEventEditViewController()
            form.eventStore = store
            form.event = event
            form.editViewDelegate = answer
            form.presentationController?.delegate = answer
            // The form keeps its delegate weakly, so it also owns it and frees it with itself.
            objc_setAssociatedObject(form, &owned, answer, .OBJC_ASSOCIATION_RETAIN)
            open = answer
            // `host.presentedViewController` tells nothing here: iOS presents such a form only
            // after its content loads.
            host.present(form, animated: true) { [weak answer] in answer?.isShown = true }
        }
        open = nil
        guard let saved else { throw .busy }
        return saved
    }
}

/// Whether the user saved the event, told once, or `nil` when the form never opened. UIKit lets a
/// form go with no delegate call when it refuses to present it, and when the app dismisses it from
/// code, so an answer that is let go replies as well.
private final class Answer: NSObject, @MainActor EKEventEditViewDelegate,
    UIAdaptivePresentationControllerDelegate
{
    /// Set when the form is on screen.
    var isShown = false
    private var isSaved = false
    private var reply: ((Bool?) -> Void)?

    init(_ reply: @escaping (Bool?) -> Void) { self.reply = reply }

    func eventEditViewController(
        _ form: EKEventEditViewController, didCompleteWith action: EKEventEditViewAction
    ) {
        isSaved = action == .saved
        // The form leaves closing to its delegate. The answer waits for it, so the next form
        // finds this one gone.
        form.dismiss(animated: true) { [self] in give(isSaved) }
    }

    func presentationControllerDidDismiss(_: UIPresentationController) { give(isSaved) }

    private func give(_ saved: Bool?) {
        reply?(saved)
        reply = nil
    }

    deinit { reply?(isShown ? isSaved : nil) }
}

/// The key under which a form owns its delegate.
@MainActor private var owned: UInt8 = 0
