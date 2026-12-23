import CrosstiveRuntime
import MessageUI
import UIKit
import UniformTypeIdentifiers

/// The Swift implementation of the Composer module.
final class ComposerModule: ComposerSpec {
    init() {}

    func canSendMail() async -> Bool {
        await MainActor.run { MFMailComposeViewController.canSendMail() }
    }

    func canSendText() async -> Bool {
        await MainActor.run { MFMessageComposeViewController.canSendText() }
    }

    func mail(mail: Mail) async throws(ComposerError) -> ComposeResult {
        // Later calls of the module do not wait while the files are read.
        await Task.yield()
        var attachments: [Attachment] = []
        for uri in mail.attachments ?? [] { attachments.append(try Attachment(uri, reading: true)) }
        return try await Screen.mail(mail, attachments: attachments)
    }

    func text(message: TextMessage) async throws(ComposerError) -> ComposeResult {
        await Task.yield()
        var attachments: [Attachment] = []
        for uri in message.attachments ?? [] {
            attachments.append(try Attachment(uri, reading: false))
        }
        return try await Screen.text(message, attachments: attachments)
    }
}

/// A file to attach, checked. Mail takes its bytes, Messages its URL.
private struct Attachment: Sendable {
    let url: URL
    let data: Data

    init(_ uri: String, reading: Bool) throws(ComposerError) {
        guard let url = URL(string: uri), url.isFileURL else {
            throw .invalidAttachment(message: "\(uri) is not a file:// URI.")
        }
        guard (try? url.resourceValues(forKeys: [.isRegularFileKey]))?.isRegularFile == true else {
            throw .invalidAttachment(message: "\(uri) is not a file.")
        }
        guard FileManager.default.isReadableFile(atPath: url.path) else {
            throw .invalidAttachment(message: "\(uri) cannot be read.")
        }
        self.url = url
        do {
            data = reading ? try Data(contentsOf: url, options: .mappedIfSafe) : Data()
        } catch {
            throw .invalidAttachment(message: "\(uri): \(error.localizedDescription)")
        }
    }

    var mimeType: String {
        UTType(filenameExtension: url.pathExtension)?.preferredMIMEType
            ?? "application/octet-stream"
    }
}

/// Presents one compose screen and waits until the user is done with it.
@MainActor
private final class Screen: NSObject, @preconcurrency MFMailComposeViewControllerDelegate,
    @preconcurrency MFMessageComposeViewControllerDelegate, UIAdaptivePresentationControllerDelegate
{
    /// The screen that is open. Its controller owns it, so it goes when the controller does.
    private static weak var current: Screen?
    private var continuation: CheckedContinuation<Result<ComposeResult, ComposerError>, Never>?

    private init(_ continuation: CheckedContinuation<Result<ComposeResult, ComposerError>, Never>) {
        self.continuation = continuation
    }

    /// Whether the controller got on screen.
    private var isShown = false

    // UIKit lets the controller go with no delegate call when it refuses to present it, and when
    // the app dismisses a controller under it.
    deinit { continuation?.resume(returning: isShown ? .success(.cancelled) : .failure(.busy)) }

    static func mail(_ mail: Mail, attachments: [Attachment]) async throws(ComposerError)
        -> ComposeResult
    {
        guard MFMailComposeViewController.canSendMail() else { throw .unavailable }
        return try await show { screen in
            let controller = MFMailComposeViewController()
            controller.mailComposeDelegate = screen
            controller.setToRecipients(mail.to)
            controller.setCcRecipients(mail.cc)
            controller.setBccRecipients(mail.bcc)
            controller.setSubject(mail.subject ?? "")
            controller.setMessageBody(mail.body ?? "", isHTML: mail.html == true)
            for attachment in attachments {
                controller.addAttachmentData(
                    attachment.data, mimeType: attachment.mimeType,
                    fileName: attachment.url.lastPathComponent)
            }
            return .success(controller)
        }
    }

    static func text(_ message: TextMessage, attachments: [Attachment]) async throws(ComposerError)
        -> ComposeResult
    {
        guard MFMessageComposeViewController.canSendText(),
            attachments.isEmpty || MFMessageComposeViewController.canSendAttachments()
        else { throw .unavailable }
        return try await show { screen in
            let controller = MFMessageComposeViewController()
            controller.messageComposeDelegate = screen
            controller.recipients = message.to
            controller.body = message.body
            for attachment in attachments
            where !controller.addAttachmentURL(attachment.url, withAlternateFilename: nil) {
                let name = attachment.url.lastPathComponent
                return .failure(.invalidAttachment(message: "Messages does not take \(name)."))
            }
            return .success(controller)
        }
    }

    /// `make` builds the controller inside, so nothing here keeps it after UIKit lets it go.
    private static func show(
        _ make: (Screen) -> Result<UIViewController, ComposerError>
    ) async throws(ComposerError) -> ComposeResult {
        guard let host = await AppScreen.ready(), current == nil else { throw .busy }
        let result = await withCheckedContinuation { continuation in
            let screen = Screen(continuation)
            switch make(screen) {
            case .failure(let error): screen.answer(.failure(error))
            case .success(let controller):
                controller.presentationController?.delegate = screen
                // The controller holds its delegate weakly, so it also owns it.
                objc_setAssociatedObject(controller, &owned, screen, .OBJC_ASSOCIATION_RETAIN)
                current = screen
                // `host.presentedViewController` tells nothing here: iOS presents such a screen
                // only after its content loads.
                host.present(controller, animated: true) { [weak screen] in screen?.isShown = true }
            }
        }
        return try result.get()
    }

    func mailComposeController(
        _ controller: MFMailComposeViewController, didFinishWith result: MFMailComposeResult,
        error: (any Error)?
    ) {
        let message = error?.localizedDescription ?? "Mail could not send or save the email."
        close(controller) {
            switch result {
            case .sent: .success(.sent)
            case .saved: .success(.saved)
            case .cancelled: .success(.cancelled)
            default: .failure(.failed(message: message))
            }
        }
    }

    func messageComposeViewController(
        _ controller: MFMessageComposeViewController, didFinishWith result: MessageComposeResult
    ) {
        close(controller) {
            switch result {
            case .sent: .success(.sent)
            case .cancelled: .success(.cancelled)
            default: .failure(.failed(message: "Messages could not send the message."))
            }
        }
    }

    /// The user swiped the screen away.
    func presentationControllerDidDismiss(_: UIPresentationController) {
        answer(.success(.cancelled))
    }

    /// Answers once the screen is gone, since the app may show something of its own next.
    private func close(
        _ controller: UIViewController,
        with result: () -> Result<ComposeResult, ComposerError>
    ) {
        let result = result()
        controller.dismiss(animated: true) { self.answer(result) }
    }

    private func answer(_ result: Result<ComposeResult, ComposerError>) {
        if Self.current === self { Self.current = nil }
        continuation?.resume(returning: result)
        continuation = nil
    }
}

/// The key under which a controller owns its delegate.
@MainActor private var owned: UInt8 = 0
