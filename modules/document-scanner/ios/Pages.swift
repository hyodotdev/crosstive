import CoreGraphics
import UIKit
import VisionKit

/// Writes what the user scanned into the app's cache.
enum Pages {
    /// The longer side of an A4 page, in points.
    private static let paperHeight = 842.0

    static func write(_ scan: Scan, limit: Int, asPDF: Bool) throws(DocumentScannerError)
        -> ScannedDocument
    {
        let folder = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            .appendingPathComponent(
                "crosstive-document-scanner/\(UUID().uuidString)", isDirectory: true)
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let pages = try (0..<min(limit, scan.pages.pageCount)).map { index in
                // A page takes tens of megabytes until it is written.
                try autoreleasepool {
                    try write(
                        scan.pages.imageOfPage(at: index),
                        to: folder.appendingPathComponent("page-\(index + 1).jpg"))
                }
            }
            var pdf: URL?
            if asPDF {
                let file = folder.appendingPathComponent("document.pdf")
                try writePDF(pages, to: file)
                pdf = file
            }
            return ScannedDocument(pages: pages, pdfUri: pdf?.absoluteString)
        } catch {
            try? FileManager.default.removeItem(at: folder)
            throw .failed(message: error.localizedDescription)
        }
    }

    private static func write(_ image: UIImage, to file: URL) throws -> ScannedPage {
        // A PDF shows the pixels as they are, whatever way up the file says they go.
        guard let data = image.upright.jpegData(compressionQuality: 0.9) else {
            throw CocoaError(.fileWriteUnknown)
        }
        try data.write(to: file, options: .atomic)
        return ScannedPage(
            uri: file.absoluteString,
            width: UInt32((image.size.width * image.scale).rounded()),
            height: UInt32((image.size.height * image.scale).rounded()))
    }

    /// One page for each picture, which the PDF holds as the JPEG it already is.
    private static func writePDF(_ pages: [ScannedPage], to file: URL) throws {
        guard let pdf = CGContext(file as CFURL, mediaBox: nil, nil) else {
            throw CocoaError(.fileWriteUnknown)
        }
        for page in pages {
            guard let url = URL(string: page.uri), let source = CGDataProvider(url: url as CFURL),
                let picture = CGImage(
                    jpegDataProviderSource: source, decode: nil, shouldInterpolate: true,
                    intent: .defaultIntent)
            else { throw CocoaError(.fileReadCorruptFile) }
            let scale = paperHeight / Double(max(picture.width, picture.height))
            var box = CGRect(
                x: 0, y: 0, width: Double(picture.width) * scale,
                height: Double(picture.height) * scale)
            pdf.beginPage(mediaBox: &box)
            pdf.draw(picture, in: box)
            pdf.endPage()
        }
        pdf.closePDF()
    }
}

extension UIImage {
    fileprivate var upright: UIImage {
        guard imageOrientation != .up else { return self }
        let format = UIGraphicsImageRendererFormat()
        format.scale = scale
        format.opaque = true
        return UIGraphicsImageRenderer(size: size, format: format).image { _ in
            draw(at: .zero)
        }
    }
}
