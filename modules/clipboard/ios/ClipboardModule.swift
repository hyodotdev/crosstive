import Foundation
import ImageIO
import UIKit
import UniformTypeIdentifiers

/// The Swift implementation of the Clipboard module, over `UIPasteboard.general`.
final class ClipboardModule: ClipboardSpec {
    init() {}

    func text() async throws(ClipboardError) -> String? {
        try await Pasteboard.run { board throws(ClipboardError) in
            if board.hasStrings {
                // A refused paste prompt reads nothing although a string is there.
                guard let strings = board.strings, !strings.isEmpty else { throw .permissionDenied }
                return strings.first { !$0.isEmpty }
            }
            if board.hasURLs {
                guard let url = board.urls?.first else { throw .permissionDenied }
                return url.absoluteString
            }
            return nil
        }
    }

    func setText(text: String, options: CopyOptions) async throws(ClipboardError) {
        try await Pasteboard.run { board throws(ClipboardError) in
            board.setItems(
                [[UTType.utf8PlainText.identifier: text]], options: try Self.settings(options))
        }
    }

    func html() async throws(ClipboardError) -> String? {
        try await Pasteboard.run { board throws(ClipboardError) in
            for (index, types) in (board.types(forItemSet: nil) ?? []).enumerated() {
                guard let type = Self.richTypes.first(where: types.contains) else { continue }
                let data = board.data(forPasteboardType: type, inItemSet: IndexSet(integer: index))
                guard let data = data?.first else { throw .permissionDenied }
                let html = try Self.html(from: data, type: type)
                return html.isEmpty ? nil : html
            }
            return nil
        }
    }

    func setHtml(html: String, text: String, options: CopyOptions) async throws(ClipboardError) {
        try await Pasteboard.run { board throws(ClipboardError) in
            let item: [String: Any] = [
                UTType.html.identifier: Data(html.utf8),
                UTType.utf8PlainText.identifier: text,
            ]
            board.setItems([item], options: try Self.settings(options))
        }
    }

    func image() async throws(ClipboardError) -> ClipboardImage? {
        try await Pasteboard.run { board throws(ClipboardError) in
            guard board.hasImages else { return nil }
            let picture: Picture
            if let (index, type) = Self.firstImageData(in: board) {
                // ImageIO decodes at the reduced size, so a huge picture never fills memory.
                let data = board.data(forPasteboardType: type, inItemSet: IndexSet(integer: index))
                guard let data = data?.first else { throw .permissionDenied }
                guard let source = CGImageSourceCreateWithData(data as CFData, nil),
                    let decoded = try? Self.png(from: source)
                else {
                    throw .failed(message: "The picture on the clipboard could not be decoded.")
                }
                picture = decoded
            } else {
                guard let image = board.images?.first else { throw .permissionDenied }
                picture = Self.png(from: image)
            }
            let directory = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
                .appendingPathComponent("crosstive-clipboard")
            let file = directory.appendingPathComponent(UUID().uuidString)
                .appendingPathExtension("png")
            do {
                try FileManager.default.createDirectory(
                    at: directory, withIntermediateDirectories: true)
                try picture.data.write(to: file)
            } catch {
                throw .failed(message: error.localizedDescription)
            }
            return ClipboardImage(
                uri: file.absoluteString, width: picture.width, height: picture.height)
        }
    }

    func setImage(uri: String, options: CopyOptions) async throws(ClipboardError) {
        try await Pasteboard.run { board throws(ClipboardError) in
            guard let url = URL(string: uri), url.isFileURL,
                let data = try? Data(contentsOf: url),
                let source = CGImageSourceCreateWithData(data as CFData, nil),
                let identifier = CGImageSourceGetType(source) as String?,
                let type = UTType(identifier), type.conforms(to: .image),
                CGImageSourceGetCount(source) > 0
            else { throw .unreadable }
            var item: [String: Any] = [identifier: data]
            // Most apps paste PNG and JPEG; other formats also go as PNG.
            if type != .png, type != .jpeg {
                item[UTType.png.identifier] = try Self.png(from: source).data
            }
            board.setItems([item], options: try Self.settings(options))
        }
    }

    func contents() async throws(ClipboardError) -> ClipboardContents {
        try await Pasteboard.run { Self.contents(of: $0) }
    }

    func clear() async throws(ClipboardError) {
        try await Pasteboard.run { $0.items = [] }
    }

    func changed() -> AsyncStream<ClipboardContents> {
        AsyncStream { continuation in
            // NotificationCenter removes an observer from any thread.
            nonisolated(unsafe) let observer = NotificationCenter.default.addObserver(
                forName: UIPasteboard.changedNotification, object: UIPasteboard.general,
                queue: nil
            ) { _ in
                continuation.yield(Self.contents(of: .general))
            }
            continuation.onTermination = { _ in
                NotificationCenter.default.removeObserver(observer)
            }
        }
    }

    /// Rich forms of text, in the order that keeps the most of the original.
    private static let richTypes = [UTType.html, .webArchive, .rtf, .flatRTFD].map(\.identifier)

    /// Reads only types and `has…`, which the paste prompt does not guard.
    private static func contents(of board: UIPasteboard) -> ClipboardContents {
        let types = Set((board.types(forItemSet: nil) ?? []).joined())
        return ClipboardContents(
            text: board.hasStrings || board.hasURLs,
            html: richTypes.contains(where: types.contains),
            image: board.hasImages
        )
    }

    private static func settings(_ options: CopyOptions) throws(ClipboardError)
        -> [UIPasteboard.OptionsKey: Any]
    {
        var settings: [UIPasteboard.OptionsKey: Any] = [:]
        if options.sensitive == true {
            settings[.localOnly] = true
        }
        if let milliseconds = options.expiresAfterMsIOS {
            guard milliseconds.isFinite, milliseconds >= 0 else {
                throw .invalidInput(
                    message: "`expiresAfterMsIOS` is \(milliseconds); pass 0 or more.")
            }
            settings[.expirationDate] = Date(timeIntervalSinceNow: milliseconds / 1000)
        }
        return settings
    }

    private static func html(from data: Data, type: String) throws(ClipboardError) -> String {
        switch type {
        case UTType.html.identifier:
            return String(decoding: data, as: UTF8.self)
        case UTType.webArchive.identifier:
            // A web archive keeps the page's HTML as the data of its main resource.
            let archive = try? PropertyListSerialization.propertyList(from: data, format: nil)
            guard let main = (archive as? [String: Any])?["WebMainResource"] as? [String: Any],
                let html = main["WebResourceData"] as? Data
            else { throw .failed(message: "The web archive on the clipboard has no page.") }
            let name = main["WebResourceTextEncodingName"] as? String ?? "utf-8"
            let encoding = CFStringConvertEncodingToNSStringEncoding(
                CFStringConvertIANACharSetNameToEncoding(name as CFString))
            return String(data: html, encoding: String.Encoding(rawValue: encoding))
                ?? String(decoding: html, as: UTF8.self)
        default:
            let documentType: NSAttributedString.DocumentType =
                type == UTType.rtf.identifier ? .rtf : .rtfd
            do {
                let text = try NSAttributedString(
                    data: data, options: [.documentType: documentType], documentAttributes: nil)
                let html = try text.data(
                    from: NSRange(location: 0, length: text.length),
                    documentAttributes: [
                        .documentType: NSAttributedString.DocumentType.html,
                        .characterEncoding: String.Encoding.utf8.rawValue,
                    ])
                return String(decoding: html, as: UTF8.self)
            } catch {
                throw .failed(message: error.localizedDescription)
            }
        }
    }

    /// The longest side, in pixels, of a PNG the module writes; a larger picture is scaled down.
    private static let maxSide = 4096

    private struct Picture {
        let data: Data
        let width: UInt32
        let height: UInt32
    }

    /// The first item and type that hold a picture ImageIO decodes. Reads only types.
    private static func firstImageData(in board: UIPasteboard) -> (Int, String)? {
        let decodable = Set(CGImageSourceCopyTypeIdentifiers() as? [String] ?? [])
        for (index, types) in (board.types(forItemSet: nil) ?? []).enumerated() {
            let type = types.first {
                decodable.contains($0) && UTType($0)?.conforms(to: .image) == true
            }
            if let type { return (index, type) }
        }
        return nil
    }

    /// The first picture of `source` as PNG, turned upright and within `maxSide`.
    private static func png(from source: CGImageSource) throws(ClipboardError) -> Picture {
        let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
        let width = properties?[kCGImagePropertyPixelWidth] as? Int ?? 0
        let height = properties?[kCGImagePropertyPixelHeight] as? Int ?? 0
        let upright: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: min(max(width, height), maxSide),
        ]
        let png = NSMutableData()
        guard max(width, height) > 0,
            let image = CGImageSourceCreateThumbnailAtIndex(source, 0, upright as CFDictionary),
            let destination = CGImageDestinationCreateWithData(
                png, UTType.png.identifier as CFString, 1, nil)
        else { throw .unreadable }
        CGImageDestinationAddImage(destination, image, nil)
        guard CGImageDestinationFinalize(destination) else { throw .unreadable }
        return Picture(
            data: png as Data, width: UInt32(image.width), height: UInt32(image.height))
    }

    /// `image` as PNG, turned upright by drawing it, and within `maxSide`.
    private static func png(from image: UIImage) -> Picture {
        let pixels = CGSize(
            width: image.size.width * image.scale, height: image.size.height * image.scale)
        let fit = min(1, CGFloat(maxSide) / max(pixels.width, pixels.height, 1))
        let size = CGSize(
            width: max(1, (pixels.width * fit).rounded()),
            height: max(1, (pixels.height * fit).rounded()))
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.preferredRange = .standard
        let data = UIGraphicsImageRenderer(size: size, format: format).pngData { _ in
            image.draw(in: CGRect(origin: .zero, size: size))
        }
        return Picture(data: data, width: UInt32(size.width), height: UInt32(size.height))
    }
}

/// Runs pasteboard work one call at a time, off the cooperative threads: a read
/// waits there while the system asks the user whether the app may paste.
private enum Pasteboard {
    private static let queue = DispatchQueue(label: "io.github.hyodotdev.crosstive.clipboard")

    static func run<T: Sendable>(
        _ work: @escaping @Sendable (UIPasteboard) throws(ClipboardError) -> T
    ) async throws(ClipboardError) -> T {
        let result: Result<T, ClipboardError> = await withCheckedContinuation { continuation in
            queue.async {
                do throws(ClipboardError) {
                    continuation.resume(returning: .success(try work(.general)))
                } catch {
                    continuation.resume(returning: .failure(error))
                }
            }
        }
        return try result.get()
    }
}
