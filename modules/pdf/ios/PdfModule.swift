import CrosstiveRuntime
import PDFKit
import UIKit

/// The Swift implementation of the Pdf module.
final class PdfModule: PdfSpec {
    /// The longest side of a picture, as on the other platforms: a larger one takes more memory
    /// than an app has.
    private static let longestSide: UInt32 = 16_384

    init() {}

    func info(uri: String, password: String?) async throws(PdfError) -> PdfInfo {
        PdfInfo(try await PdfFile.open(uri, password: password))
    }

    func text(uri: String, page: UInt32, password: String?) async throws(PdfError) -> String {
        try await Self.page(page, of: PdfFile.open(uri, password: password)).string ?? ""
    }

    func render(uri: String, page: UInt32, options: PdfRenderOptions?) async throws(PdfError)
        -> PdfImage
    {
        let document = try await PdfFile.open(uri, password: options?.password)
        let page = try Self.page(page, of: document)
        let shown = page.shownSize
        guard shown.width > 0, shown.height > 0 else { throw .unreadable }
        let longest = min(max(options?.maxSize ?? 2048, 1), Self.longestSide)
        let scale = CGFloat(longest) / max(shown.width, shown.height)
        let size = CGSize(
            width: max((shown.width * scale).rounded(), 1),
            height: max((shown.height * scale).rounded(), 1))
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true
        let png = UIGraphicsImageRenderer(size: size, format: format).pngData { context in
            UIColor.white.setFill()
            context.fill(CGRect(origin: .zero, size: size))
            // PDF counts from the bottom, and the page turns itself upright.
            context.cgContext.translateBy(x: 0, y: size.height)
            context.cgContext.scaleBy(x: size.width / shown.width, y: -size.height / shown.height)
            page.draw(with: .cropBox, to: context.cgContext)
        }
        do {
            let directory = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
                .appendingPathComponent("crosstive-pdf")
            try FileManager.default.createDirectory(
                at: directory, withIntermediateDirectories: true)
            let file = directory.appendingPathComponent("\(UUID().uuidString).png")
            try png.write(to: file)
            return PdfImage(
                uri: file.absoluteString, width: UInt32(size.width), height: UInt32(size.height))
        } catch {
            throw .failed(message: error.localizedDescription)
        }
    }

    private static func page(_ index: UInt32, of document: PDFDocument) throws(PdfError) -> PDFPage
    {
        guard index < document.pageCount, let page = document.page(at: Int(index)) else {
            throw .invalidInput(message: "There is no page \(index).")
        }
        return page
    }
}

enum PdfFile {
    /// The open and unlocked file.
    static func open(_ uri: String, password: String?) async throws(PdfError) -> PDFDocument {
        guard let url = URL(string: uri), let data = try await read(url) else { throw .notFound }
        guard let document = PDFDocument(data: data) else { throw .unreadable }
        if document.isLocked, !document.unlock(withPassword: password ?? "") {
            throw .wrongPassword
        }
        guard document.pageCount > 0 else { throw .unreadable }
        return document
    }

    /// The file, of which only the parts that are used take up memory.
    private static func read(_ url: URL) async throws(PdfError) -> Data? {
        if url.isFileURL { return try? Data(contentsOf: url, options: .alwaysMapped) }
        guard url.scheme?.lowercased().hasPrefix("http") == true else { return nil }
        guard let (file, response) = try? await URLSession.shared.download(from: url),
            let status = (response as? HTTPURLResponse)?.statusCode
        else { throw .network }
        // The mapped file lasts as long as the data.
        defer { try? FileManager.default.removeItem(at: file) }
        return 200..<300 ~= status ? try? Data(contentsOf: file, options: .alwaysMapped) : nil
    }
}

extension PDFPage {
    /// The size as the page shows, after its rotation.
    var shownSize: CGSize {
        let size = bounds(for: .cropBox).size
        return rotation % 180 == 0 ? size : CGSize(width: size.height, height: size.width)
    }
}

extension PdfInfo {
    init(_ document: PDFDocument) {
        let size = document.page(at: 0)?.shownSize ?? .zero
        let text = { (key: PDFDocumentAttribute) -> String? in
            let value = document.documentAttributes?[key] as? String
            return value?.isEmpty == true ? nil : value
        }
        self.init(
            pageCount: UInt32(document.pageCount), width: Double(size.width),
            height: Double(size.height), title: text(.titleAttribute),
            author: text(.authorAttribute))
    }
}
