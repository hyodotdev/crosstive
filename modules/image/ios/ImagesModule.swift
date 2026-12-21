import Foundation
import SDWebImage

/// The Swift implementation of the Images module, on SDWebImage's shared cache.
final class ImagesModule: ImagesSpec {
    init() {
        Pictures.started
    }

    func prefetch(sources: [String], options: PrefetchOptions) async -> Bool {
        let pictures = sources.compactMap { source in Pictures.url(source).map { (source, $0) } }
        guard !pictures.isEmpty else { return pictures.count == sources.count }
        let policy = options.cachePolicy ?? .disk
        let skipped = await withTaskGroup(of: Bool.self) { group in
            for (source, url) in pictures {
                group.addTask { await Self.load(source, url, options.headers, policy) }
            }
            var failed = 0
            for await arrived in group where !arrived { failed += 1 }
            return failed
        }
        return skipped == 0 && pictures.count == sources.count
    }

    func cachePath(source: String) async -> String? {
        guard let url = Pictures.url(source), Pictures.isRemote(url),
            let key = SDWebImageManager.shared.cacheKey(for: url),
            SDImageCache.shared.diskImageDataExists(withKey: key),
            let path = SDImageCache.shared.cachePath(forKey: key),
            FileManager.default.fileExists(atPath: path)
        else { return nil }
        return URL(fileURLWithPath: path).absoluteString
    }

    func diskCacheSize() async -> Double {
        Double(await SDImageCache.shared.calculateSize().1)
    }

    func clearMemoryCache() async {
        Pictures.clearMemory()
    }

    func clearDiskCache() async {
        await SDImageCache.shared.clearDiskOnCompletion()
    }

    /// Loads one picture into the cache as `policy` says, and returns whether it arrived.
    private static func load(
        _ source: String, _ url: URL, _ headers: [String: String]?, _ policy: CachePolicy
    ) async -> Bool {
        var (options, context) = Pictures.request(
            url, headers: headers, policy: policy, priority: .low)
        switch policy {
        case .disk where Pictures.isRemote(url):
            // The bytes on disk, from which views of any size decode their own copy.
            if let key = SDWebImageManager.shared.cacheKey(for: url),
                SDImageCache.shared.diskImageDataExists(withKey: key)
            {
                return true
            }
            context[.storeCacheType] = SDImageCacheType.disk.rawValue
            options.insert(.decodeFirstFrameOnly)
        case .disk, .memory:
            // Decoded at its own size, under the key that views of every size look up.
            context[.storeCacheType] = SDImageCacheType.memory.rawValue
            context[.animatedImageClass] = SDAnimatedImage.self
            context[.imageDecodeOptions] = [SDImageCoderOption.pictureSource: source]
            context[.imageThumbnailPixelSize] = NSValue(cgSize: Pictures.fullSize)
        case .none:
            context[.storeCacheType] = SDImageCacheType.none.rawValue
            options.insert(.decodeFirstFrameOnly)
        }
        let request = (options, context)
        return await withCheckedContinuation { continuation in
            SDWebImageManager.shared.loadImage(
                with: url, options: request.0, context: request.1, progress: nil
            ) { image, _, _, _, finished, _ in
                if finished { continuation.resume(returning: image != nil) }
            }
        }
    }
}
