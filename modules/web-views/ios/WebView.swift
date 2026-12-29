import CrosstiveRuntime
import UIKit
import WebKit

/// A web page the app shows. Everything runs on the main thread.
final class WebView: UIView, WebViewSpec {
    var events = WebViewEvents()

    private var props: WebViewProps?
    private var web: WKWebView?
    private var watches: [NSKeyValueObservation] = []

    /// The address the app asked for. `opens` does not limit its site.
    private var asked: URL?
    /// The `baseUrl` until the page from `html` is there. WebKit asks about that page as if it
    /// came from this address, which `opens` does not limit either.
    private var ownBase: URL?
    /// The address of the page that is there. `WKWebView.url` is already the next one while a
    /// page loads or redirects.
    private var shown: URL?
    /// The load of the page from `html`, and whether the view shows that page or is about to.
    /// WebKit neither loads it again nor goes back to it.
    private var ownLoad: WKNavigation?
    private var isOwnPage = false
    /// What the page itself is loading.
    private var pending: URLRequest?
    /// What did not load. The view hides the page before it until something else loads.
    private var failed: Failure?
    private struct Failure {
        /// `nil` for the page from `html`, and for an address that is none of the web.
        let request: URLRequest?
        let address: String
        /// Whether the page before the one that failed is still there.
        let hidesPage: Bool
    }
    /// What the app knows, which begins with an empty view.
    private var last = WebPage(
        url: "", title: "", loading: false, progress: 1, canGoBack: false, canGoForward: false)

    /// Whether the page the app asked for is there, so scripts and messages reach it.
    private var isReady = false
    /// Whether the page that is there finished, also while another one is asked for.
    private var isWhole = false
    /// What the app asked for and WebKit has not started to load. When it is only another place in
    /// the page that is there, WebKit goes there without a load.
    private var unstarted: (request: URLRequest, load: WKNavigation?)?
    /// What comes after the empty page that replaces one from `html`.
    private var successor: URLRequest?
    private var waiting: [() -> Void] = []

    func update(_ props: WebViewProps) {
        let old = self.props
        self.props = props
        let web = web ?? make(props)
        show(props, old, in: web)
        if old == nil || old?.url != props.url || old?.html != props.html
            || old?.baseUrl != props.baseUrl
        {
            load(props, in: web)
        }
    }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        putPagesFirst()
    }

    /// Lets the swipe that leaves the screen begin only where the page has no page before it.
    private func putPagesFirst() {
        guard window != nil, let web, web.allowsBackForwardNavigationGestures else { return }
        let swipes = web.gestureRecognizers?.filter { $0 is UIScreenEdgePanGestureRecognizer } ?? []
        var parent = superview
        while let view = parent {
            for pan in view.gestureRecognizers ?? []
            where pan is UIPanGestureRecognizer && !(view is UIScrollView) {
                swipes.forEach(pan.require(toFail:))
            }
            parent = view.superview
        }
    }

    // MARK: Commands

    func reload() {
        guard let web else { return }
        if let request = failed?.request {
            // Once the page's process ended, loading its address would add it to the history again.
            if failed?.hidesPage == false, request.url == web.backForwardList.currentItem?.url {
                web.reload()
            } else {
                open(request, in: web)
            }
        } else if let props, isOwnPage || failed != nil {
            load(props, in: web)
        } else {
            web.reload()
        }
    }

    func stop() {
        unstarted = nil
        successor = nil
        web?.stopLoading()
        web?.scrollView.refreshControl?.endRefreshing()
    }

    func goBack() {
        if failed?.hidesPage == true {
            // What waits was for the page that failed.
            waiting = []
            isReady = isWhole
            reveal()
        } else if let web, let props, isAfterOwnPage {
            load(props, in: web)
        } else {
            web?.goBack()
        }
    }

    func goForward() {
        web?.goForward()
    }

    func runScript(script: String) {
        whenReady { [weak self] in self?.run(script) }
    }

    func postMessage(data: Json) {
        guard
            let json = try? JSONSerialization.data(
                withJSONObject: data.jsonObject, options: .fragmentsAllowed)
        else { return }
        let script = PageScripts.message(String(decoding: json, as: UTF8.self))
        whenReady { [weak self] in
            // The page may have led to another site since.
            guard let self, mayTalk(to: Site(shown)) else { return }
            run(script)
        }
    }

    private func whenReady(_ command: @escaping () -> Void) {
        if isReady { command() } else { waiting.append(command) }
    }

    private func run(_ script: String) {
        web?.evaluateJavaScript(script, completionHandler: nil)
    }

    // MARK: The system's view

    private func make(_ props: WebViewProps) -> WKWebView {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = props.keepsData == false ? .nonPersistent() : .default()
        configuration.allowsInlineMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback =
            props.autoplays == true ? [] : .audio
        if #available(iOS 15.4, *) { configuration.preferences.isElementFullscreenEnabled = true }
        if let name = props.appName {
            configuration.applicationNameForUserAgent =
                [configuration.applicationNameForUserAgent, name].compactMap(\.self).joined(
                    separator: " ")
        }
        configuration.userContentController.add(Listener(self), name: PageScripts.handler)

        let web = WKWebView(frame: bounds, configuration: configuration)
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        web.navigationDelegate = self
        web.uiDelegate = self
        // The app keeps the view out of the bars itself.
        web.scrollView.contentInsetAdjustmentBehavior = .never
        addSubview(web)
        self.web = web
        let changed: @Sendable (WKWebView) -> Void = { [weak self] _ in
            MainActor.assumeIsolated { self?.tell() }
        }
        watches = [
            web.observe(\.url) { web, _ in changed(web) },
            web.observe(\.title) { web, _ in changed(web) },
            web.observe(\.isLoading) { web, _ in changed(web) },
            web.observe(\.estimatedProgress) { web, _ in changed(web) },
            web.observe(\.canGoBack) { web, _ in changed(web) },
            web.observe(\.canGoForward) { web, _ in changed(web) },
        ]
        return web
    }

    private func show(_ props: WebViewProps, _ old: WebViewProps?, in web: WKWebView) {
        if old == nil || old?.script != props.script || old?.zooms != props.zooms {
            let scripts = web.configuration.userContentController
            scripts.removeAllUserScripts()
            scripts.addUserScript(
                WKUserScript(
                    source: PageScripts.bridge, injectionTime: .atDocumentStart,
                    forMainFrameOnly: false))
            for script in [
                props.zooms == false ? PageScripts.noZoom : nil, props.script.map(PageScripts.own),
            ] {
                guard let script else { continue }
                scripts.addUserScript(
                    WKUserScript(
                        source: script, injectionTime: .atDocumentStart, forMainFrameOnly: true))
            }
        }
        if web.allowsBackForwardNavigationGestures != (props.goesBack == true) {
            web.allowsBackForwardNavigationGestures = props.goesBack == true
            putPagesFirst()
        }
        web.scrollView.isScrollEnabled = props.scrolls != false
        web.customUserAgent = props.userAgent
        if #available(iOS 16.4, *) {
            #if DEBUG
                web.isInspectable = props.inspectable ?? true
            #else
                web.isInspectable = props.inspectable ?? false
            #endif
        }
        if old == nil || old?.transparent != props.transparent {
            let isClear = props.transparent == true
            web.isOpaque = !isClear
            web.backgroundColor = isClear ? .clear : .systemBackground
            web.scrollView.backgroundColor = isClear ? .clear : nil
        }
        if props.pullToRefresh == true, web.scrollView.refreshControl == nil {
            web.scrollView.refreshControl = UIRefreshControl(
                frame: .zero,
                primaryAction: UIAction { [weak self] _ in self?.reload() })
        } else if props.pullToRefresh != true {
            web.scrollView.refreshControl = nil
        }
    }

    private func load(_ props: WebViewProps, in web: WKWebView) {
        isReady = false
        asked = nil
        unstarted = nil
        successor = nil
        ownBase = nil
        if props.html != nil { isOwnPage = true }
        reveal()
        if let html = props.html {
            ownBase = props.baseUrl.flatMap(URL.init)
            ownLoad = web.loadHTMLString(html, baseURL: ownBase)
            return
        }
        guard let address = props.url, !address.isEmpty else { return }
        guard let url = URL(string: address), url.isWeb || url.isFileURL else {
            web.stopLoading()
            fail(nil, .failed, "Not a web or file address", address: address)
            return
        }
        var request = URLRequest(url: url)
        for (name, value) in props.headers ?? [:] {
            request.setValue(value, forHTTPHeaderField: name)
        }
        asked = url
        // Moving inside the page does not end the load of another one.
        if isWhole, web.isLoading { web.stopLoading() }
        // A page that still loads finishes by itself.
        let mayMove = url.fragment != nil && (isWhole || !web.isLoading)
        let load = open(request, in: web)
        if mayMove { unstarted = (request, load) }
    }

    @discardableResult
    private func open(_ request: URLRequest, in web: WKWebView) -> WKNavigation? {
        if let url = request.url, url.isFileURL {
            web.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
        } else {
            web.load(request)
        }
    }

    // MARK: What the page is and what happened to it

    /// Whether the page before this one is the one from `html`.
    private var isAfterOwnPage: Bool {
        props?.html != nil && !isOwnPage && isReady && web?.canGoBack == false
    }

    /// Tells the app about the page when something about it changed.
    private func tell() {
        guard let web else { return }
        if !web.isLoading {
            web.scrollView.refreshControl?.endRefreshing()
            // The page may have changed its own address, which is no load.
            shown = web.url
        }
        defer { if !web.isLoading, unstarted != nil { arrive() } }
        let page = WebPage(
            url: failed?.address ?? address,
            title: failed == nil ? web.title ?? "" : "",
            loading: web.isLoading,
            progress: web.isLoading ? web.estimatedProgress : 1,
            canGoBack: web.canGoBack || isAfterOwnPage || failed?.hidesPage == true,
            canGoForward: web.canGoForward)
        guard page != last else { return }
        last = page
        events.changed(page)
    }

    /// The address as the app sees it: a page from `html` has none.
    private var address: String {
        guard !isOwnPage, let url = web?.url, url.scheme != "about" else { return "" }
        return url.absoluteString
    }

    /// `request` is `nil` for what has none, which `address` then names.
    private func fail(
        _ request: URLRequest?, _ reason: WebFailureReason, _ message: String, address: String = ""
    ) {
        let address = request?.url?.absoluteString ?? address
        failed = Failure(
            request: request, address: address, hidesPage: reason != .stopped && web?.url != nil)
        web?.isHidden = true
        events.failed(WebFailure(url: address, reason: reason, status: nil, message: message))
        tell()
    }

    private func reveal() {
        failed = nil
        web?.isHidden = false
        tell()
    }

    // MARK: Messages

    fileprivate func received(_ message: WKScriptMessage) {
        guard let text = message.body as? String,
            let parts = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [Any],
            parts.count == 2, let kind = parts[0] as? String
        else { return }
        let isMain = message.frameInfo.isMainFrame
        if kind == "height", isMain, failed == nil, let height = parts[1] as? Double {
            events.sized(WebSize(height: height))
        } else if kind == "message", let data = Json(jsonObject: parts[1]) {
            let site = Site(message.frameInfo.securityOrigin)
            // A frame without a site could be anyone's.
            guard mayTalk(to: site), isMain || site != nil else { return }
            events.messageReceived(WebMessage(data: data, origin: site?.description ?? "null"))
        }
    }

    /// Whether the app exchanges messages with `site`, or with a page that has none.
    private func mayTalk(to site: Site?) -> Bool {
        guard let props else { return false }
        if let rules = props.messageOrigins {
            return site?.matches(rules)
                ?? (rules.contains("*") || props.html != nil && props.baseUrl == nil)
        }
        let own = Site(URL(string: (props.html == nil ? props.url : props.baseUrl) ?? ""))
        return site == own
    }
}

/// Holds the view weakly: WebKit keeps a message handler as long as the page.
private final class Listener: NSObject, WKScriptMessageHandler {
    private weak var view: WebView?

    init(_ view: WebView) { self.view = view }

    func userContentController(_: WKUserContentController, didReceive message: WKScriptMessage) {
        view?.received(message)
    }
}

// MARK: - Where the page may go

extension WebView: WKNavigationDelegate {
    func webView(
        _ web: WKWebView, decidePolicyFor action: WKNavigationAction,
        preferences: WKWebpagePreferences,
        decisionHandler:
            @escaping @MainActor (WKNavigationActionPolicy, WKWebpagePreferences) -> Void
    ) {
        preferences.allowsContentJavaScript = props?.javaScript != false
        let policy = policy(for: action)
        if policy == .allow, action.targetFrame?.isMainFrame == true { pending = action.request }
        decisionHandler(policy, preferences)
    }

    /// WebKit writes the address of a site its own way, such as with a slash at the end.
    private func isOwnBase(_ url: URL) -> Bool {
        guard let ownBase else { return false }
        return ownBase.isWeb ? Site(ownBase) == Site(url) : ownBase == url
    }

    /// Whether `url` is a place in the page that is there, such as `#prices`.
    private func isInPage(_ url: URL) -> Bool {
        guard url.fragment != nil, let shown else { return false }
        let addresses = [url, shown].map { $0.absoluteString.prefix { $0 != "#" } }
        return addresses[0] == addresses[1]
    }

    private func policy(for action: WKNavigationAction) -> WKNavigationActionPolicy {
        guard let url = action.request.url, let scheme = url.scheme?.lowercased() else {
            return .cancel
        }
        if action.shouldPerformDownload {
            offer(url, name: nil, type: nil, size: nil)
            return .cancel
        }
        if action.targetFrame?.isMainFrame == true, isOwnBase(url) || isInPage(url) {
            return .allow
        }
        switch scheme {
        case "http", "https":
            // `nil` is the frame of a new window.
            guard action.targetFrame?.isMainFrame != false, let opens = props?.opens,
                let site = Site(url), site != Site(asked), !site.matches(opens)
            else { return .allow }
            events.linkLeft(WebLink(url: url.absoluteString, reason: .site))
            return .cancel
        case "about", "blob", "data":
            return .allow
        case "file":
            return asked?.isFileURL == true ? .allow : .cancel
        default:
            events.linkLeft(WebLink(url: url.absoluteString, reason: .app))
            return .cancel
        }
    }

    func webView(
        _ web: WKWebView, decidePolicyFor response: WKNavigationResponse,
        decisionHandler: @escaping @MainActor (WKNavigationResponsePolicy) -> Void
    ) {
        let http = response.response as? HTTPURLResponse
        let disposition = http?.value(forHTTPHeaderField: "Content-Disposition")?.lowercased()
        if !response.canShowMIMEType || disposition?.hasPrefix("attachment") == true,
            let url = response.response.url
        {
            let bytes = response.response.expectedContentLength
            offer(
                url, name: response.response.suggestedFilename, type: response.response.mimeType,
                size: bytes < 0 ? nil : Double(bytes))
            decisionHandler(.cancel)
            return
        }
        if response.isForMainFrame, let http, http.statusCode >= 400 {
            events.failed(
                WebFailure(
                    url: http.url?.absoluteString ?? "", reason: .http,
                    status: UInt32(http.statusCode),
                    message: HTTPURLResponse.localizedString(forStatusCode: http.statusCode)))
        }
        decisionHandler(.allow)
    }

    private func offer(_ url: URL, name: String?, type: String?, size: Double?) {
        let path = url.lastPathComponent
        let name = name ?? (path.isEmpty || path == "/" ? "download" : path)
        web?.evaluateJavaScript("navigator.userAgent") { [weak self] agent, _ in
            self?.events.downloadStarted(
                WebDownload(
                    url: url.absoluteString, fileName: name, mimeType: type, size: size,
                    userAgent: agent as? String))
        }
    }

    func webView(_: WKWebView, didStartProvisionalNavigation load: WKNavigation!) {
        if load === unstarted?.load { unstarted = nil }
    }

    func webView(_: WKWebView, didCommit load: WKNavigation!) {
        isOwnPage = ownLoad != nil && load === ownLoad
        if isOwnPage { ownBase = nil }
        shown = web?.url
        isWhole = false
        unstarted = nil
        reveal()
    }

    func webView(_: WKWebView, didFinish _: WKNavigation!) {
        arrive()
    }

    /// The page that the app asked for, or the one that a link led to, is there.
    private func arrive() {
        let place = unstarted?.request
        unstarted = nil
        if let place, isOwnPage, let web {
            // It is the page from `html` with this address. WebKit loads the real one only after another.
            successor = place
            ownLoad = web.loadHTMLString("", baseURL: nil)
            return
        }
        if let successor, let web {
            self.successor = nil
            open(successor, in: web)
            return
        }
        isReady = true
        isWhole = true
        events.loaded(WebLoad(url: address))
        let commands = waiting
        waiting = []
        for command in commands { command() }
    }

    func webView(
        _: WKWebView, didFailProvisionalNavigation _: WKNavigation!, withError error: any Error
    ) {
        didFail(error)
    }

    func webView(_: WKWebView, didFail _: WKNavigation!, withError error: any Error) {
        didFail(error)
    }

    private func didFail(_ error: any Error) {
        // The view stopped the load itself: it became a link of the app or a download, or `stop` ran.
        guard let error = error as? URLError, error.code != .cancelled else {
            tell()
            return
        }
        let url = error.failingURL ?? pending?.url
        let request = pending?.url == url ? pending : url.map { URLRequest(url: $0) }
        guard let request else { return }
        fail(request, WebFailureReason(error.code), error.localizedDescription)
    }

    func webViewWebContentProcessDidTerminate(_ web: WKWebView) {
        isReady = false
        isWhole = false
        unstarted = nil
        let request = failed?.request ?? (isOwnPage ? nil : web.url.map { URLRequest(url: $0) })
        fail(request, .stopped, "The system ended the page's process")
    }
}

extension WebFailureReason {
    fileprivate init(_ code: URLError.Code) {
        self =
            switch code {
            case .notConnectedToInternet, .dataNotAllowed, .internationalRoamingOff,
                .networkConnectionLost, .cannotFindHost, .dnsLookupFailed, .cannotConnectToHost:
                .network
            case .fileDoesNotExist: .notFound
            case .timedOut: .timedOut
            case .secureConnectionFailed, .serverCertificateUntrusted, .serverCertificateHasBadDate,
                .serverCertificateNotYetValid, .serverCertificateHasUnknownRoot,
                .appTransportSecurityRequiresSecureConnection:
                .insecure
            default: .failed
            }
    }
}

// MARK: - What the page asks for

extension WebView: WKUIDelegate {
    func webView(
        _ web: WKWebView, createWebViewWith _: WKWebViewConfiguration,
        for action: WKNavigationAction,
        windowFeatures _: WKWindowFeatures
    ) -> WKWebView? {
        guard let url = action.request.url, !url.absoluteString.isEmpty, url.isWeb else {
            return nil
        }
        if props?.opensWindows == false {
            events.linkLeft(WebLink(url: url.absoluteString, reason: .window))
        } else {
            web.load(action.request)
        }
        return nil
    }

    func webView(
        _: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
        initiatedByFrame _: WKFrameInfo,
        completionHandler: @escaping @MainActor () -> Void
    ) {
        ask(message, cancels: false) { _ in completionHandler() }
    }

    func webView(
        _: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
        initiatedByFrame _: WKFrameInfo, completionHandler: @escaping @MainActor (Bool) -> Void
    ) {
        ask(message, cancels: true) { completionHandler($0 != nil) }
    }

    func webView(
        _: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?,
        initiatedByFrame _: WKFrameInfo, completionHandler: @escaping @MainActor (String?) -> Void
    ) {
        ask(prompt, cancels: true, text: defaultText ?? "", then: completionHandler)
    }

    /// Shows a dialog of the page and gives back what the user typed, or `nil` when they cancelled.
    private func ask(
        _ message: String, cancels: Bool, text: String? = nil,
        then reply: @escaping @MainActor (String?) -> Void
    ) {
        let answer = Answer(reply)
        Task {
            // The app is not active until a moment after a question of the system, as for the camera.
            guard let screen = await AppScreen.ready(), window != nil else { return }
            screen.present(dialog(message, cancels: cancels, text: text, answer), animated: true)
        }
    }

    private func dialog(
        _ message: String, cancels: Bool, text: String?, _ answer: Answer
    ) -> UIAlertController {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        if let text { alert.addTextField { $0.text = text } }
        if cancels {
            alert.addAction(
                UIAlertAction(title: Self.word("Cancel"), style: .cancel) { _ in answer.give(nil) })
        }
        let okay = UIAlertAction(title: Self.word("OK"), style: .default) { [weak alert] _ in
            answer.give(alert?.textFields?.first?.text ?? "")
        }
        alert.addAction(okay)
        return alert
    }

    /// One of the words UIKit has in the user's language.
    private static func word(_ key: String) -> String {
        Bundle(for: UIApplication.self).localizedString(forKey: key, value: nil, table: nil)
    }

    func webView(
        _: WKWebView, requestMediaCapturePermissionFor _: WKSecurityOrigin,
        initiatedByFrame _: WKFrameInfo,
        type: WKMediaCaptureType,
        decisionHandler: @escaping @MainActor (WKPermissionDecision) -> Void
    ) {
        let needed: [WebPermission] =
            switch type {
            case .camera: [.camera]
            case .microphone: [.microphone]
            case .cameraAndMicrophone: [.camera, .microphone]
            @unknown default: []
            }
        let isAllowed = !needed.isEmpty && needed.allSatisfy { props?.allows?.contains($0) == true }
        // The system still asks the user once for the app.
        decisionHandler(isAllowed ? .grant : .deny)
    }

    @available(iOS 27, *)
    func webView(
        _: WKWebView, requestGeolocationPermissionFor _: WKSecurityOrigin,
        initiatedByFrame _: WKFrameInfo,
        decisionHandler: @escaping @MainActor (WKPermissionDecision) -> Void
    ) {
        decisionHandler(props?.allows?.contains(.location) == true ? .grant : .deny)
    }
}

/// The one answer a page waits for: `nil` when its dialog goes away without a button, as with the
/// screen under it.
@MainActor
private final class Answer {
    private var reply: (@MainActor (String?) -> Void)?

    init(_ reply: @escaping @MainActor (String?) -> Void) { self.reply = reply }

    func give(_ text: String?) {
        reply?(text)
        reply = nil
    }

    deinit {
        guard let reply else { return }
        Task { @MainActor in reply(nil) }
    }
}
