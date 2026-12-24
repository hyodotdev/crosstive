import Foundation
import ImageIO

/// A picture from a file, turned the way it is shown.
struct Picture: Sendable {
    /// Text stays readable at this size, and a larger picture would take hundreds of megabytes.
    private static let longestSide = 4096

    let image: CGImage
    /// The size of the picture in the file, turned the same way.
    let size: CGSize

    init?(_ url: URL) {
        guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
            let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
            let width = properties[kCGImagePropertyPixelWidth] as? Int,
            let height = properties[kCGImagePropertyPixelHeight] as? Int
        else { return nil }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: min(max(width, height), Self.longestSide),
        ]
        guard
            let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
        else { return nil }
        self.image = image
        let scale = Double(max(width, height)) / Double(max(image.width, image.height))
        size = CGSize(width: Double(image.width) * scale, height: Double(image.height) * scale)
    }
}
