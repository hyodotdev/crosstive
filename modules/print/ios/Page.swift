import UIKit
import WebKit

/// HTML in a web view that is on no screen, with everything it links to loaded.
@MainActor
final class Page: NSObject {
    /// How long the HTML may take to load what it links to.
    private static let limit = 30

    /// The app's own files. The page's file has to be under the same path to be loaded.
    private static let home = URL(fileURLWithPath: NSHomeDirectory(), isDirectory: true)

    private let webView: WKWebView
    private let folder: URL
    private var continuation: CheckedContinuation<Result<Void, PrintError>, Never>?
    private var hasPage = false

    static func load(_ html: String, size: CGSize) async throws(PrintError) -> Page {
        let page = Page(size: size)
        try await page.load(html)
        return page
    }

    private init(size: CGSize) {
        let configuration = WKWebViewConfiguration()
        // Stops the scripts of the HTML, and not what the module asks the page.
        configuration.defaultWebpagePreferences.allowsContentJavaScript = false
        webView = WKWebView(
            frame: CGRect(origin: .zero, size: size), configuration: configuration)
        folder = Self.home.appendingPathComponent(
            "Library/Caches/crosstive-print/\(UUID().uuidString)", isDirectory: true)
    }

    /// A formatter that lays the page out on paper. It works while this object exists.
    var formatter: UIPrintFormatter { webView.viewPrintFormatter() }

    func writePDF(to file: URL, paper: CGRect, content: CGRect) throws {
        let renderer = PaperRenderer(paper: paper, content: content)
        renderer.addPrintFormatter(formatter, startingAtPageAt: 0)
        let pages = renderer.numberOfPages
        renderer.prepare(forDrawingPages: NSRange(location: 0, length: pages))
        try UIGraphicsPDFRenderer(bounds: paper).writePDF(to: file) { context in
            // HTML that shows nothing is one empty page.
            if pages == 0 { context.beginPage() }
            for index in 0..<pages {
                context.beginPage()
                renderer.drawPage(at: index, in: content)
            }
        }
    }

    private func load(_ html: String) async throws(PrintError) {
        // What it holds may be private, and the page has it once it is loaded.
        defer { try? FileManager.default.removeItem(at: folder) }
        let file = folder.appendingPathComponent("page.html")
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            // The byte order mark tells the web view that the text is UTF-8.
            try (Data([0xEF, 0xBB, 0xBF]) + Data(html.utf8)).write(to: file)
        } catch {
            throw .failed(message: error.localizedDescription)
        }
        let timeout = Task {
            try await Task.sleep(nanoseconds: UInt64(Self.limit) * 1_000_000_000)
            finish("The page did not load within \(Self.limit) seconds.")
        }
        let result = await withCheckedContinuation { continuation in
            self.continuation = continuation
            webView.navigationDelegate = self
            // Loaded from a file, the page may show the app's own files.
            webView.loadFileURL(file, allowingReadAccessTo: Self.home)
        }
        timeout.cancel()
        webView.navigationDelegate = nil
        webView.stopLoading()
        try result.get()
    }

    /// Whether the pictures and fonts are there. It also loads the pictures a page puts off until
    /// someone scrolls to them.
    private static let isReady = """
        const pictures = [...document.images];
        for (const picture of pictures) picture.loading = 'eager';
        return document.readyState === 'complete' && document.fonts.status === 'loaded'
          && pictures.every((picture) => picture.complete);
        """

    private func finish(_ failure: String?) {
        continuation?.resume(
            returning: failure.map { .failure(.failed(message: $0)) } ?? .success(()))
        continuation = nil
    }
}

extension Page: WKNavigationDelegate {
    // The HTML is what prints, and not a page it would go on to.
    func webView(
        _ webView: WKWebView, decidePolicyFor action: WKNavigationAction
    ) async -> WKNavigationActionPolicy {
        guard action.targetFrame?.isMainFrame ?? true else { return .allow }
        defer { hasPage = true }
        return hasPage ? .cancel : .allow
    }

    func webView(_ webView: WKWebView, didFinish _: WKNavigation?) {
        Task {
            // Asking again needs no handler in the page, whose scripts are off.
            while continuation != nil {
                let ready = try? await webView.callAsyncJavaScript(
                    Self.isReady, contentWorld: .defaultClient)
                if ready as? Bool == true { return finish(nil) }
                try? await Task.sleep(nanoseconds: 50_000_000)
            }
        }
    }

    func webView(_: WKWebView, didFail _: WKNavigation?, withError error: any Error) {
        finish(error.localizedDescription)
    }

    func webView(
        _: WKWebView, didFailProvisionalNavigation _: WKNavigation?, withError error: any Error
    ) {
        finish(error.localizedDescription)
    }

    func webViewWebContentProcessDidTerminate(_: WKWebView) {
        finish("iOS closed the page while it loaded.")
    }
}

/// Lays formatters out on paper of a given size instead of a printer's.
private final class PaperRenderer: UIPrintPageRenderer {
    private let paper: CGRect
    private let content: CGRect

    init(paper: CGRect, content: CGRect) {
        self.paper = paper
        self.content = content
        super.init()
    }

    override var paperRect: CGRect { paper }
    override var printableRect: CGRect { content }
}
