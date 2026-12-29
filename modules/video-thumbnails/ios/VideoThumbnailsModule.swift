import AVFoundation
import UIKit

/// The Swift implementation of the VideoThumbnails module.
final class VideoThumbnailsModule: VideoThumbnailsSpec {
    init() {}

    func generate(uri: String, options: ThumbnailOptions) async throws(VideoThumbnailsError)
        -> Thumbnail
    {
        guard let url = URL(string: uri), url.isFileURL || url.scheme == "https" else {
            throw .unreadable
        }
        let generator = AVAssetImageGenerator(asset: AVURLAsset(url: url))
        // Turns the frame upright, so the size is the one shown.
        generator.appliesPreferredTrackTransform = true
        if let maxSize = options.maxSize {
            // Only ever makes the frame smaller.
            let side = CGFloat(max(maxSize, 1))
            generator.maximumSize = CGSize(width: side, height: side)
        }
        let milliseconds = options.positionMs ?? 0
        let time = CMTime(
            seconds: milliseconds.isFinite ? max(milliseconds, 0) / 1000 : 0,
            preferredTimescale: 600)
        guard let frame = await Self.frame(of: generator, at: time) else { throw .unreadable }
        do {
            let directory = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
                .appendingPathComponent("crosstive-video-thumbnails")
            try FileManager.default.createDirectory(
                at: directory, withIntermediateDirectories: true)
            let file = directory.appendingPathComponent("\(UUID().uuidString).jpg")
            let jpeg = UIImage(cgImage: frame).jpegData(
                compressionQuality: CGFloat(min(max(options.quality ?? 0.8, 0), 1)))
            guard let jpeg else { throw CocoaError(.fileWriteUnknown) }
            try jpeg.write(to: file)
            return Thumbnail(
                uri: file.absoluteString, width: UInt32(frame.width), height: UInt32(frame.height))
        } catch {
            throw .failed(message: error.localizedDescription)
        }
    }

    /// The frame the generator finds near `time`; `nil` when the video has none.
    private static func frame(of generator: AVAssetImageGenerator, at time: CMTime) async
        -> CGImage?
    {
        // The async `image(at:)` needs iOS 16; this one calls back once for the one time.
        await withCheckedContinuation { continuation in
            generator.generateCGImagesAsynchronously(forTimes: [NSValue(time: time)]) {
                _, image, _, _, _ in
                continuation.resume(returning: image)
            }
        }
    }
}
