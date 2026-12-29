import CoreGraphics
import ImageIO
import UIKit

/// The Swift implementation of the Print module.
final class PrintModule: PrintSpec {
    init() {}

    func html(html: String, options: PrintOptions) async throws(PrintError) -> Bool? {
        try await PrintScreen.show(options) { () async throws(PrintError) in
            .page(try await Page.load(html, size: CGSize(width: 595, height: 842)))
        }
    }

    func file(uri: String, options: PrintOptions) async throws(PrintError) -> Bool? {
        // Later calls of the module do not wait while the file is read.
        await Task.yield()
        guard let url = URL(string: uri), url.isFileURL, Self.isPDF(url) || Self.isPicture(url)
        else { throw .unreadable }
        return try await PrintScreen.show(options) { () async throws(PrintError) in
            guard UIPrintInteractionController.canPrint(url) else { throw .unreadable }
            return .file(url)
        }
    }

    func pdf(html: String, options: PdfOptions) async throws(PrintError) -> PdfFile {
        let paper = CGRect(x: 0, y: 0, width: options.width ?? 595, height: options.height ?? 842)
        let margin = options.margin ?? 36
        let content = paper.insetBy(dx: margin, dy: margin)
        // `insetBy` returns the null rectangle, whose size is zero, when nothing is left.
        // `paper.width` of a negative width is positive.
        guard margin >= 0, paper.size.width > 0, paper.size.height > 0 else {
            throw .invalidInput(message: "A side or the margin is not a length.")
        }
        guard paper.width <= Self.longestSide, paper.height <= Self.longestSide else {
            throw .invalidInput(message: "A side is longer than 14400 points.")
        }
        guard content.width >= 1, content.height >= 1 else {
            throw .invalidInput(message: "The margins leave no room on the page.")
        }
        let page = try await Page.load(html, size: content.size)
        // A directory of its own, so a name can repeat.
        let directory = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("crosstive-print/\(UUID().uuidString)", isDirectory: true)
        let file = directory.appendingPathComponent("\(Self.fileName(options.name)).pdf")
        do {
            try FileManager.default.createDirectory(
                at: directory, withIntermediateDirectories: true)
            try await page.writePDF(to: file, paper: paper, content: content)
        } catch {
            try? FileManager.default.removeItem(at: directory)
            throw .failed(message: error.localizedDescription)
        }
        guard let document = CGPDFDocument(file as CFURL), document.numberOfPages > 0 else {
            try? FileManager.default.removeItem(at: directory)
            throw .failed(message: "iOS wrote no PDF.")
        }
        return PdfFile(uri: file.absoluteString, pages: UInt32(document.numberOfPages))
    }

    /// The name without what a file system refuses, or the app's name.
    private static func fileName(_ wanted: String?) -> String {
        var name = wanted?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        if name.isEmpty {
            let names = ["CFBundleDisplayName", "CFBundleName"].lazy.compactMap {
                Bundle.main.object(forInfoDictionaryKey: $0) as? String
            }
            name = names.first ?? "Document"
        }
        let refused = CharacterSet(charactersIn: "/\\:*?\"<>|").union(.controlCharacters)
        name = name.components(separatedBy: refused).joined(separator: "-")
        // A file name has at most 255 bytes.
        while name.utf8.count > 200 { name.removeLast() }
        return name
    }

    /// The longest side a page of a PDF can have, in points.
    private static let longestSide: CGFloat = 14_400

    private static func isPDF(_ url: URL) -> Bool {
        guard let document = CGPDFDocument(url as CFURL) else { return false }
        // The document opens itself when its password is empty.
        return document.isUnlocked && document.numberOfPages > 0
    }

    /// Reads the picture as a small one: only then does iOS tell that a file ends early.
    private static func isPicture(_ url: URL) -> Bool {
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceThumbnailMaxPixelSize: 64,
        ]
        guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
            CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) != nil
        else { return false }
        return CGImageSourceGetStatusAtIndex(source, 0) == .statusComplete
    }
}
