import CrosstiveRuntime
import PDFKit
import UIKit

/// The pages of a PDF file. Everything runs on the main thread.
final class PdfView: UIView, PdfViewSpec {
    var events = PdfViewEvents()

    private let pages = PDFKit.PDFView()
    private var props: PdfViewProps?
    /// Counts the files, so a slow one does not replace the one after it.
    private var turn = 0
    private var lastPage: Int?
    /// The page to show once the view has a size.
    private var waiting: Int?

    override init(frame: CGRect) {
        super.init(frame: frame)
        pages.frame = bounds
        pages.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        pages.displayMode = .singlePageContinuous
        pages.displayDirection = .vertical
        pages.backgroundColor = .clear
        pages.pageShadowsEnabled = false
        pages.delegate = self
        addSubview(pages)
        NotificationCenter.default.addObserver(
            self, selector: #selector(tellPage), name: .PDFViewPageChanged, object: pages)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        nil
    }

    func update(_ props: PdfViewProps) {
        let old = self.props
        self.props = props
        let gap = CGFloat(max(props.pageGap ?? 8, 0))
        pages.pageBreakMargins = UIEdgeInsets(top: 0, left: 0, bottom: gap, right: 0)
        if old == nil || old?.uri != props.uri || old?.password != props.password {
            load(props)
        } else {
            fit()
        }
    }

    func goToPage(page: UInt32) {
        guard let document = pages.document else {
            waiting = Int(page)
            return
        }
        show(Int(page), of: document)
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        fit()
    }

    private func load(_ props: PdfViewProps) {
        turn += 1
        let turn = turn
        pages.document = nil
        lastPage = nil
        waiting = Int(props.initialPage ?? 0)
        let (uri, password) = (props.uri, props.password)
        Task { [weak self] in
            let result = await Opened.open(uri, password: password)
            guard let self, self.turn == turn else { return }
            switch result {
            case .success(let opened):
                self.pages.document = opened.document
                self.events.loaded(PdfInfo(opened.document))
                self.fit()
            case .failure(let error):
                self.events.failed(PdfFailure(reason: error.reason))
            }
        }
    }

    /// Lets the page fill the width, and goes to the page that waits for a size.
    private func fit() {
        guard let document = pages.document, bounds.width > 0, bounds.height > 0 else { return }
        let fitting = pages.scaleFactorForSizeToFit
        guard fitting > 0 else { return }
        let atFit = pages.scaleFactor <= pages.minScaleFactor * 1.001 || waiting != nil
        pages.minScaleFactor = fitting
        pages.maxScaleFactor = fitting * CGFloat(max(props?.maxZoom ?? 4, 1))
        if atFit { pages.scaleFactor = fitting }
        if let page = waiting {
            waiting = nil
            show(page, of: document)
            tellPage()
        }
    }

    private func show(_ index: Int, of document: PDFDocument) {
        guard let page = document.page(at: min(max(index, 0), document.pageCount - 1)) else {
            return
        }
        let top = page.bounds(for: .cropBox)
        pages.go(to: PDFDestination(page: page, at: CGPoint(x: top.minX, y: top.maxY)))
    }

    @objc private func tellPage() {
        guard waiting == nil, let document = pages.document, let page = pages.currentPage else {
            return
        }
        let index = document.index(for: page)
        guard index != lastPage else { return }
        lastPage = index
        events.pageChanged(
            PdfPosition(page: UInt32(index), pageCount: UInt32(document.pageCount)))
    }
}

extension PdfView: PDFViewDelegate {
    nonisolated func pdfViewWillClick(onLink sender: PDFKit.PDFView, with url: URL) {
        MainActor.assumeIsolated { events.linkPressed(PdfLink(url: url.absoluteString)) }
    }
}

/// An open file on its way to the main thread. Only one thread has it at a time.
private struct Opened: @unchecked Sendable {
    let document: PDFDocument

    /// Runs beside the main thread, which a large file would hold up.
    static func open(_ uri: String, password: String?) async -> Result<Opened, PdfError> {
        do throws(PdfError) {
            return .success(Opened(document: try await PdfFile.open(uri, password: password)))
        } catch {
            return .failure(error)
        }
    }
}

extension PdfError {
    fileprivate var reason: PdfFailureReason {
        switch self {
        case .notFound: .notFound
        case .network: .network
        case .wrongPassword: .wrongPassword
        case .unavailable: .unavailable
        case .unreadable, .invalidInput, .failed: .unreadable
        }
    }
}
