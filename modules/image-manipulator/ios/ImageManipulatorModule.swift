import ImageIO
import UIKit
import UniformTypeIdentifiers

/// The Swift implementation of the ImageManipulator module.
final class ImageManipulatorModule: ImageManipulatorSpec {
    init() {}

    func resize(uri: String, maxWidth: UInt32, quality: Float) async throws(ImageManipulatorError)
        -> ImageFile
    {
        // Later calls of the module do not wait for this work.
        await Task.yield()
        guard let url = URL(string: uri), url.isFileURL,
            let source = CGImageSourceCreateWithURL(url as CFURL, nil),
            let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
            let storedWidth = properties[kCGImagePropertyPixelWidth] as? Double,
            let storedHeight = properties[kCGImagePropertyPixelHeight] as? Double
        else { throw .unreadable }
        // The file stores the size before the picture is turned upright.
        let turned = (properties[kCGImagePropertyOrientation] as? UInt32 ?? 1) > 4
        let width = turned ? storedHeight : storedWidth
        let scale = min(1, Double(max(1, maxWidth)) / width)
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            // Decodes at this size, so a large photo never fills the memory.
            kCGImageSourceThumbnailMaxPixelSize: (max(storedWidth, storedHeight) * scale).rounded(),
        ]
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
        else {
            throw .unreadable
        }
        do {
            let directory = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
                .appendingPathComponent("crosstive-image-manipulator")
            try FileManager.default.createDirectory(
                at: directory, withIntermediateDirectories: true)
            let file = directory.appendingPathComponent("\(UUID().uuidString).jpg")
            let jpeg = UIImage(cgImage: image).jpegData(
                compressionQuality: CGFloat(min(max(quality, 0), 1)))
            guard let jpeg else { throw CocoaError(.fileWriteUnknown) }
            try jpeg.write(to: file)
            return ImageFile(
                uri: file.absoluteString, width: UInt32(image.width), height: UInt32(image.height))
        } catch {
            throw .failed(message: error.localizedDescription)
        }
    }
}
