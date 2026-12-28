import ImageIO
import SDWebImage
import UIKit

/// What the module and its views share: the SDWebImage setup, sources, and cache rules.
enum Pictures {
    /// Registers the decoders for animated WebP and HEIC, the one that sizes a view's
    /// picture, and the download, once. GIF, APNG, and stills are built in.
    static let started: Void = {
        SDImageCodersManager.shared.addCoder(SDImageAWebPCoder.shared)
        SDImageCodersManager.shared.addCoder(SDImageHEICCoder.shared)
        SDImageCodersManager.shared.addCoder(CoverCoder.shared)
        let config = SDWebImageDownloader.shared.config
        // An app that has its own keeps it.
        if config.operationClass == nil { config.operationClass = HeaderDownload.self }
    }()

    /// The URL of a `source`: an `https://`, `http://`, `file://`, or `data:` URI, or a path.
    static func url(_ source: String) -> URL? {
        if source.hasPrefix("/") { return URL(fileURLWithPath: source) }
        guard let url = URL(string: source), url.scheme != nil else { return nil }
        return url
    }

    static func isRemote(_ url: URL) -> Bool {
        url.scheme == "http" || url.scheme == "https"
    }

    /// The SDWebImage options and context of a request.
    static func request(
        _ url: URL, headers: [String: String]?, policy: CachePolicy, priority: ImagePriority
    ) -> (SDWebImageOptions, [SDWebImageContextOption: Any]) {
        var options: SDWebImageOptions = [.retryFailed, .handleCookies]
        switch priority {
        case .low: options.insert(.lowPriority)
        case .high: options.insert(.highPriority)
        case .normal: break
        }
        var context: [SDWebImageContextOption: Any] = [:]
        if let headers, !headers.isEmpty {
            context[.downloadRequestModifier] = SDWebImageDownloaderRequestModifier(
                headers: headers)
        }
        // A file or a data URI is already on the device, so only memory keeps it.
        let disk = policy == .disk && isRemote(url)
        switch policy {
        case .none:
            options.insert(.fromLoaderOnly)
            context[.storeCacheType] = SDImageCacheType.none.rawValue
            context[.originalStoreCacheType] = SDImageCacheType.none.rawValue
            context[.originalQueryCacheType] = SDImageCacheType.none.rawValue
        case .memory, .disk:
            // The decoded picture stays in memory; the disk keeps the downloaded bytes, from
            // which a view of another size decodes its own.
            context[.storeCacheType] = SDImageCacheType.memory.rawValue
            context[.originalStoreCacheType] =
                (disk ? SDImageCacheType.disk : SDImageCacheType.none).rawValue
            // Disk only: SDWebImage writes a picture it decoded from disk for one view's box
            // into memory under the original key, where a larger view must not find it.
            context[.originalQueryCacheType] = SDImageCacheType.disk.rawValue
        }
        return (options, context)
    }

    /// The box a full-size decode asks for: no picture reaches it, so nothing is downscaled,
    /// and its memory entry holds only full-size pictures.
    static let fullSize = CGSize(width: 1e6, height: 1e6)

    /// The memory cache key of `url` decoded at its own size, which serves a view of any size.
    static func fullSizeKey(_ url: URL) -> String? {
        SDWebImageManager.shared.cacheKey(
            for: url, context: [.imageThumbnailPixelSize: NSValue(cgSize: fullSize)])
    }

    /// The picture's own pixel size, upright, by source; `CoverCoder` fills it as it decodes.
    nonisolated(unsafe) static let pixelSizes = NSCache<NSString, NSValue>()

    static func clearMemory() {
        SDImageCache.shared.clearMemory()
        pixelSizes.removeAllObjects()
        BlurHash.clear()
    }

    /// Parses `#RRGGBB` or `#RRGGBBAA`.
    static func color(_ text: String?) -> UIColor? {
        guard let text, text.hasPrefix("#"), let value = UInt64(text.dropFirst(), radix: 16)
        else { return nil }
        let channels: [UInt64]
        switch text.count {
        case 7: channels = [value >> 16, value >> 8, value, 255]
        case 9: channels = [value >> 24, value >> 16, value >> 8, value]
        default: return nil
        }
        let parts = channels.map { CGFloat($0 & 255) / 255 }
        return UIColor(red: parts[0], green: parts[1], blue: parts[2], alpha: parts[3])
    }
}

/// Keeps the app's `Authorization` and `Cookie` with the origin of the picture on a redirect.
final class HeaderDownload: SDWebImageDownloaderOperation, @unchecked Sendable {
    override func urlSession(
        _ session: URLSession, task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
        completionHandler: @escaping @Sendable (URLRequest?) -> Void
    ) {
        var request = request
        let asked = task.originalRequest
        let isHome = request.url?.origin == asked?.url?.origin
        for name in ["Authorization", "Cookie"] {
            guard let value = asked?.value(forHTTPHeaderField: name) else { continue }
            request.setValue(isHome ? value : nil, forHTTPHeaderField: name)
        }
        completionHandler(request)
    }
}

extension URL {
    /// The scheme, host, and port.
    fileprivate var origin: [String?] {
        let scheme = scheme?.lowercased()
        return [scheme, host?.lowercased(), String(port ?? (scheme == "https" ? 443 : 80))]
    }
}

extension SDImageCoderOption {
    /// The `source` a view decodes; `CoverCoder` acts only on decodes that name one.
    static let pictureSource = SDImageCoderOption(rawValue: "crosstive.image.source")
}

/// Decodes a view's picture no larger than it needs to cover the box asked for, and records
/// the picture's own size. SDWebImage alone decodes only as large as fits inside the box.
/// It passes every decode to the coders registered before it.
final class CoverCoder: NSObject, SDAnimatedImageCoder, @unchecked Sendable {
    static let shared = CoverCoder()
    private let inner: (any SDAnimatedImageCoder)?

    private override init() {
        inner = nil
        super.init()
    }

    required init?(animatedImageData data: Data?, options: [SDImageCoderOption: Any]? = nil) {
        guard let data,
            let type = Self.others().lazy.compactMap({
                $0.canDecode(from: data) ? type(of: $0) as? any SDAnimatedImageCoder.Type : nil
            }).first,
            let inner = type.init(animatedImageData: data, options: Self.adjusted(options, data))
        else { return nil }
        self.inner = inner
        super.init()
    }

    func canDecode(from data: Data?) -> Bool {
        Self.others().contains { $0.canDecode(from: data) }
    }

    func decodedImage(with data: Data?, options: [SDImageCoderOption: Any]? = nil) -> UIImage? {
        guard let data else { return nil }
        let options = Self.adjusted(options, data)
        for coder in Self.others() where coder.canDecode(from: data) {
            return coder.decodedImage(with: data, options: options)
        }
        return nil
    }

    func canEncode(to format: SDImageFormat) -> Bool { false }

    func encodedData(
        with image: UIImage?, format: SDImageFormat, options: [SDImageCoderOption: Any]? = nil
    ) -> Data? { nil }

    var animatedImageData: Data? { inner?.animatedImageData }
    var animatedImageFrameCount: UInt { inner?.animatedImageFrameCount ?? 0 }
    var animatedImageLoopCount: UInt { inner?.animatedImageLoopCount ?? 0 }

    func animatedImageFrame(at index: UInt) -> UIImage? {
        inner?.animatedImageFrame(at: index)
    }

    func animatedImageDuration(at index: UInt) -> TimeInterval {
        inner?.animatedImageDuration(at: index) ?? 0
    }

    /// The coders SDWebImage would try without this one, the latest added first.
    private static func others() -> [any SDImageCoder] {
        (SDImageCodersManager.shared.coders ?? []).reversed().filter { !($0 is CoverCoder) }
    }

    /// `options` with a box that covers the view's, when a view asked.
    private static func adjusted(_ options: [SDImageCoderOption: Any]?, _ data: Data)
        -> [SDImageCoderOption: Any]?
    {
        guard var options, let source = options[.pictureSource] as? String,
            let header = Header(data)
        else { return options }
        Pictures.pixelSizes.setObject(NSValue(cgSize: header.upright), forKey: source as NSString)
        guard let box = (options[.decodeThumbnailPixelSize] as? NSValue)?.cgSizeValue else {
            return options
        }
        let fraction = max(box.width / header.upright.width, box.height / header.upright.height)
        // SDWebImage compares the box with the picture as stored, before it is turned.
        options[.decodeThumbnailPixelSize] =
            fraction < 1
            ? NSValue(
                cgSize: CGSize(
                    width: (header.stored.width * fraction).rounded(.up),
                    height: (header.stored.height * fraction).rounded(.up)))
            : nil
        options[.decodePreserveAspectRatio] = true
        return options
    }

    /// The stored and the upright pixel size. Reads only the header.
    private struct Header {
        let stored: CGSize
        let upright: CGSize

        init?(_ data: Data) {
            guard let source = CGImageSourceCreateWithData(data as CFData, nil),
                let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil)
                    as? [CFString: Any],
                let width = properties[kCGImagePropertyPixelWidth] as? Double,
                let height = properties[kCGImagePropertyPixelHeight] as? Double,
                width > 0, height > 0
            else { return nil }
            stored = CGSize(width: width, height: height)
            // Orientations 5 to 8 turn the picture a quarter.
            let turned = (properties[kCGImagePropertyOrientation] as? Int).map { $0 >= 5 } ?? false
            upright = turned ? CGSize(width: height, height: width) : stored
        }
    }
}
