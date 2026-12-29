import AuthenticationServices
import CrosstiveRuntime
import SafariServices
import UIKit

/// The Swift implementation of the WebBrowser module.
final class WebBrowserModule: WebBrowserSpec {
    /// The calls of `dismiss` and the reloads, for a page that still waits for the screen.
    private let stops = Stops()

    init() {}

    func open(url: String, options: BrowserOptions) async throws(WebBrowserError) {
        guard let page = URL(string: url), page.isWeb else { throw notWeb(url) }
        try await Page.show(page, options: options, unless: stops, after: CallOrder.current)
    }

    func dismiss() async throws(WebBrowserError) {
        stops.add()
        await SignIn.cancelCurrent()
        await Page.close()
    }

    func authenticate(url: String, redirectUrl: String, options: AuthOptions)
        async throws(WebBrowserError) -> String?
    {
        guard let page = URL(string: url), page.isWeb else { throw notWeb(url) }
        guard let redirect = URL(string: redirectUrl), redirect.returnsToApp else {
            throw .invalidInput(message: "`\(redirectUrl)` cannot lead back to the app.")
        }
        let returned = try await SignIn.run(
            page, redirect: redirect, ephemeral: options.ephemeral ?? false, unless: stops,
            after: CallOrder.current)
        return returned?.absoluteString
    }

    func javaScriptStopped() {
        stops.add()
        // Nobody waits for the page any more, and it would cover the next JavaScript's screens.
        Task { @MainActor in
            Page.current?.requestClose()
            SignIn.current?.cancel()
        }
    }
}

extension URL {
    /// Whether it is a page Safari loads: `SFSafariViewController` stops the app for any other scheme.
    fileprivate var isWeb: Bool {
        guard let scheme = scheme?.lowercased(), scheme == "https" || scheme == "http" else {
            return false
        }
        return !(host ?? "").isEmpty
    }

    /// Whether the sign-in sheet can watch for it: a scheme of the app's own, or from iOS 17.4 an
    /// `https` page.
    fileprivate var returnsToApp: Bool {
        guard let scheme = scheme?.lowercased(), scheme != "http" else { return false }
        guard scheme == "https" else { return true }
        guard #available(iOS 17.4, *) else { return false }
        return !(host ?? "").isEmpty
    }
}

private func notWeb(_ url: String) -> WebBrowserError {
    .invalidInput(message: "`\(url)` is no `https://` or `http://` URL.")
}

/// `#RRGGBB` as a color, or `nil` when it is not set.
@MainActor
private func color(_ text: String?) throws(WebBrowserError) -> UIColor? {
    guard let text else { return nil }
    let digits = text.dropFirst()
    guard text.first == "#", digits.count == 6, digits.allSatisfy(\.isHexDigit),
        let value = UInt32(digits, radix: 16)
    else { throw .invalidInput(message: "`\(text)` is not a color written as #RRGGBB.") }
    func channel(_ shift: UInt32) -> CGFloat { CGFloat(value >> shift & 0xFF) / 255 }
    return UIColor(red: channel(16), green: channel(8), blue: channel(0), alpha: 1)
}

/// The page `open` shows. There is one at a time, and none during a sign-in.
@MainActor
private final class Page: NSObject, SFSafariViewControllerDelegate,
    UIAdaptivePresentationControllerDelegate
{
    /// The page on screen. The controller holds its delegates weakly.
    static var current: Page?

    private let controller: SafariPage
    /// `open`, and every `dismiss` that waits for the page to close.
    private var waiting: [CheckedContinuation<Void, Never>] = []
    private var shown = false
    private var closing = false

    private init(_ controller: SafariPage) {
        self.controller = controller
    }

    /// Shows nothing when one of `stops` came after `call`.
    static func show(
        _ url: URL, options: BrowserOptions, unless stops: Stops, after call: Int
    ) async throws(WebBrowserError) {
        let bars = try color(options.toolbarColor)
        let controls = try color(options.controlsColorIOS)
        let screen = await AppScreen.ready()
        guard !stops.came(after: call) else { return }
        guard let host = screen, current == nil, SignIn.current == nil else { throw .busy }
        let configuration = SFSafariViewController.Configuration()
        configuration.entersReaderIfAvailable = options.readerModeIOS ?? false
        configuration.barCollapsingEnabled = options.barCollapsing ?? true
        let controller = SafariPage(url: url, configuration: configuration)
        // From iOS 26 the bars are glass, and Safari no longer tints them.
        if #unavailable(iOS 26.0) {
            controller.preferredBarTintColor = bars
            controller.preferredControlTintColor = controls
        }
        controller.modalPresentationStyle =
            options.presentationIOS == .fullScreen ? .fullScreen : .pageSheet
        let page = Page(controller)
        controller.delegate = page
        controller.presentationController?.delegate = page
        controller.gone = { [weak page] in page?.finish() }
        current = page
        var refused = false
        await withCheckedContinuation { continuation in
            page.waiting.append(continuation)
            host.present(controller, animated: true) {
                MainActor.assumeIsolated {
                    page.shown = true
                    if page.closing { page.dismissController() }
                }
            }
            // UIKit refuses to present over a controller that is presenting, and calls nothing.
            if host.presentedViewController !== controller {
                refused = true
                page.finish()
            }
        }
        if refused { throw .busy }
    }

    /// Closes the page that is open, and returns once it is gone.
    static func close() async {
        guard let page = current else { return }
        await withCheckedContinuation { continuation in
            page.waiting.append(continuation)
            page.requestClose()
        }
    }

    func requestClose() {
        closing = true
        // A page still sliding in closes when it is in place.
        if shown { dismissController() }
    }

    private func dismissController() {
        // The app dismissed a controller under the page, which took the page with it.
        guard controller.presentingViewController != nil else { return finish() }
        // When the user is closing it already, a delegate call finishes it.
        guard !controller.isBeingDismissed else { return }
        controller.dismiss(animated: true) { MainActor.assumeIsolated { self.finish() } }
    }

    // Safari calls it on the main thread; its protocol does not say so.
    nonisolated func safariViewControllerDidFinish(_: SFSafariViewController) {
        MainActor.assumeIsolated { finishWhenGone(attempts: 20) }
    }

    // The user pulled the sheet down.
    func presentationControllerDidDismiss(_: UIPresentationController) {
        finish()
    }

    /// Safari closes itself after Done, and the next page needs it gone.
    private func finishWhenGone(attempts: Int) {
        guard controller.presentingViewController != nil, attempts > 0 else { return finish() }
        if let coordinator = controller.transitionCoordinator {
            let queued = coordinator.animate(alongsideTransition: nil) { _ in
                MainActor.assumeIsolated { self.finish() }
            }
            if !queued { finish() }
            return
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) {
            self.finishWhenGone(attempts: attempts - 1)
        }
    }

    private func finish() {
        guard Self.current === self else { return }
        Self.current = nil
        for continuation in waiting { continuation.resume() }
        waiting = []
    }
}

/// Safari's page, which also says when it is gone without a delegate call: when the app dismisses
/// a controller under it, UIKit takes the page away too.
@MainActor
private final class SafariPage: SFSafariViewController {
    var gone: (() -> Void)?

    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        // A page that a full-screen controller covers is still presented.
        DispatchQueue.main.async { [self] in
            if presentingViewController == nil { gone?() }
        }
    }
}

/// A sign-in in the system's web sign-in sheet.
@MainActor
private final class SignIn: NSObject, ASWebAuthenticationPresentationContextProviding {
    /// The sign-in that runs. The session holds its context provider weakly.
    static var current: SignIn?

    /// The window the sheet opens over.
    private let window: UIWindow
    private var session: ASWebAuthenticationSession?
    private var continuation: CheckedContinuation<Result<URL?, WebBrowserError>, Never>?

    private init(window: UIWindow) {
        self.window = window
    }

    /// Returns the URL the page went to when it reached `redirect`, or `nil` when the user closed it
    /// or one of `stops` came after `call`.
    static func run(
        _ url: URL, redirect: URL, ephemeral: Bool, unless stops: Stops, after call: Int
    ) async throws(WebBrowserError) -> URL? {
        let screen = await AppScreen.ready()
        guard !stops.came(after: call) else { return nil }
        guard let window = screen?.view.window, current == nil, Page.current == nil
        else { throw .busy }
        let signIn = SignIn(window: window)
        let session = signIn.session(url, redirect: redirect)
        session.prefersEphemeralWebBrowserSession = ephemeral
        session.presentationContextProvider = signIn
        current = signIn
        defer { current = nil }
        let result = await withCheckedContinuation { continuation in
            signIn.continuation = continuation
            signIn.session = session
            if !session.start() {
                signIn.finish(.failure(.failed(message: "The sign-in page did not open.")))
            }
        }
        return try result.get()
    }

    private func session(_ url: URL, redirect: URL) -> ASWebAuthenticationSession {
        let scheme = redirect.scheme?.lowercased() ?? ""
        let completion: ASWebAuthenticationSession.CompletionHandler = {
            @Sendable [self] returned, error in
            let result = Self.result(returned, error)
            Task { @MainActor in self.finish(result) }
        }
        if #available(iOS 17.4, *) {
            let path = redirect.path.isEmpty ? "/" : redirect.path
            let callback: ASWebAuthenticationSession.Callback =
                scheme == "https"
                ? .https(host: redirect.host ?? "", path: path) : .customScheme(scheme)
            return ASWebAuthenticationSession(
                url: url, callback: callback, completionHandler: completion)
        }
        return ASWebAuthenticationSession(
            url: url, callbackURLScheme: scheme, completionHandler: completion)
    }

    nonisolated private static func result(_ returned: URL?, _ error: (any Error)?)
        -> Result<URL?, WebBrowserError>
    {
        if let returned { return .success(returned) }
        guard let error else { return .success(nil) }
        if let error = error as? ASWebAuthenticationSessionError, error.code == .canceledLogin {
            return .success(nil)
        }
        return .failure(.failed(message: error.localizedDescription))
    }

    /// Ends the sign-in that runs, which then returns `nil`.
    static func cancelCurrent() {
        current?.cancel()
    }

    func cancel() {
        session?.cancel()
        finish(.success(nil))
    }

    func presentationAnchor(for _: ASWebAuthenticationSession) -> ASPresentationAnchor {
        window
    }

    private func finish(_ result: Result<URL?, WebBrowserError>) {
        continuation?.resume(returning: result)
        continuation = nil
        session = nil
    }
}
