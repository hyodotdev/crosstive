import Foundation
import SDWebImage

/// The Swift implementation of the Images module, on SDWebImage's shared cache.
final class ImagesModule: ImagesSpec {
    init() {
        Pictures.started
    }

    func prefetch(sources: [String], options: PrefetchOptions) async -> Bool {
        let urls = sources.compactMap(Pictures.url)
        guard !urls.isEmpty else { return urls.count == sources.count }
        let policy = options.cachePolicy ?? .disk
        let skipped = await withTaskGroup(of: Bool.self) { group in
            for url in urls {
                group.addTask { await Self.load(url, options.headers, policy) }
            }
            var failed = 0
            for await arrived in group where !arrived { failed += 1 }
            return failed
        }
        return skipped == 0 && urls.count == sources.count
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
    private static func load(_ url: URL, _ headers: [String: String]?, _ policy: CachePolicy)
        async -> Bool
    {
        var (options, context) = Pictures.request(
            url, headers: headers, policy: policy, priority: .low)
        // At its own size: views of any size decode their own copy from it.
        context[.storeCacheType] =
            (policy == .disk && Pictures.isRemote(url)
            ? SDImageCacheType.disk : policy == .memory ? .memory : .none).rawValue
        if policy == .disk { options.insert(.decodeFirstFrameOnly) }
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
