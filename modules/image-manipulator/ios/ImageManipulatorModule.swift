import ImageIO
import UIKit

/// The Swift implementation of the ImageManipulator module.
final class ImageManipulatorModule: ImageManipulatorSpec {
    init() {}

    func resize(uri: String, maxWidth: UInt32, quality: Float) async throws(ImageManipulatorError)
        -> ImageFile
    {
        // Later calls of the module do not wait for this work.
        await Task.yield()
        let image = try Self.read(uri) { size in
            CGFloat(max(1, maxWidth)) / size.width
        }
        return try Self.write(image, .jpeg, quality)
    }

    func edit(uri: String, steps: [EditStep], options: EditOptions)
        async throws(ImageManipulatorError) -> ImageFile
    {
        await Task.yield()
        let format = options.format ?? .jpeg
        // ImageIO reads WebP and does not write it.
        if format == .webp { throw .unsupportedFormat }
        var image = try Self.read(uri) { _ in 1 }
        for (index, step) in steps.enumerated() {
            image = try Self.apply(step, to: image, number: index + 1)
        }
        return try Self.write(image, format, options.quality ?? 0.8)
    }

    private static let longestSide = 16384

    /// The picture, upright, made smaller by what `scale` says for its size and never enlarged.
    private static func read(_ uri: String, scale: (CGSize) -> CGFloat)
        throws(ImageManipulatorError) -> CGImage
    {
        guard let url = URL(string: uri), url.isFileURL,
            let source = CGImageSourceCreateWithURL(url as CFURL, nil),
            let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
            let width = properties[kCGImagePropertyPixelWidth] as? CGFloat,
            let height = properties[kCGImagePropertyPixelHeight] as? CGFloat
        else { throw .unreadable }
        // The file stores the size before the picture is turned upright.
        let turned = (properties[kCGImagePropertyOrientation] as? UInt32 ?? 1) > 4
        let size =
            turned ? CGSize(width: height, height: width) : CGSize(width: width, height: height)
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            // Decodes at this size, so a large photo never fills the memory.
            kCGImageSourceThumbnailMaxPixelSize: (max(width, height) * min(1, scale(size)))
                .rounded(),
        ]
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary)
        else { throw .unreadable }
        return image
    }

    private static func apply(_ step: EditStep, to image: CGImage, number: Int)
        throws(ImageManipulatorError) -> CGImage
    {
        func invalid(_ reason: String) -> ImageManipulatorError {
            .invalidStep(message: "Step \(number): \(reason)")
        }
        let width = CGFloat(image.width)
        let height = CGFloat(image.height)
        switch step {
        case .crop(let x, let y, let partWidth, let partHeight):
            guard partWidth > 0, partHeight > 0 else { throw invalid("the part has no pixels.") }
            let part = CGRect(
                x: CGFloat(x), y: CGFloat(y), width: CGFloat(partWidth), height: CGFloat(partHeight)
            )
            guard CGRect(x: 0, y: 0, width: width, height: height).contains(part),
                let result = image.cropping(to: part)
            else {
                throw invalid(
                    "the part is outside of the picture, which is \(image.width) x \(image.height)."
                )
            }
            return result
        case .rotate(let degrees):
            guard degrees.isFinite else { throw invalid("`degrees` is not a number.") }
            let angle = degrees.truncatingRemainder(dividingBy: 360) * .pi / 180
            // A quarter turn has a sine that is a little off 0 or 1, which rounding hides.
            let size = CGSize(
                width: (abs(width * cos(angle)) + abs(height * sin(angle))).rounded(),
                height: (abs(width * sin(angle)) + abs(height * cos(angle))).rounded())
            return try draw(size) { context in
                context.translateBy(x: size.width / 2, y: size.height / 2)
                context.rotate(by: angle)
                UIImage(cgImage: image).draw(
                    in: CGRect(x: -width / 2, y: -height / 2, width: width, height: height))
            }
        case .flip(let direction):
            return try draw(CGSize(width: width, height: height)) { context in
                switch direction {
                case .horizontal:
                    context.translateBy(x: width, y: 0)
                    context.scaleBy(x: -1, y: 1)
                case .vertical:
                    context.translateBy(x: 0, y: height)
                    context.scaleBy(x: 1, y: -1)
                }
                UIImage(cgImage: image).draw(in: CGRect(x: 0, y: 0, width: width, height: height))
            }
        case .resize(let newWidth, let newHeight):
            guard newWidth != nil || newHeight != nil else {
                throw invalid("a resize needs a `width` or a `height`.")
            }
            let size = CGSize(
                width: newWidth.map { CGFloat($0) }
                    ?? max(1, (width * CGFloat(newHeight ?? 0) / height).rounded()),
                height: newHeight.map { CGFloat($0) }
                    ?? max(1, (height * CGFloat(newWidth ?? 0) / width).rounded()))
            guard size.width >= 1, size.height >= 1,
                max(size.width, size.height) <= CGFloat(longestSide)
            else { throw invalid("a side must be from 1 to \(longestSide) pixels.") }
            return try draw(size) { _ in
                UIImage(cgImage: image).draw(in: CGRect(origin: .zero, size: size))
            }
        }
    }

    private static func draw(_ size: CGSize, _ work: (CGContext) -> Void)
        throws(ImageManipulatorError) -> CGImage
    {
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let result = UIGraphicsImageRenderer(size: size, format: format).image { renderer in
            renderer.cgContext.interpolationQuality = .high
            work(renderer.cgContext)
        }
        guard let image = result.cgImage else {
            throw .failed(message: "There is not enough memory for the picture.")
        }
        return image
    }

    private static func write(_ image: CGImage, _ format: ImageFormat, _ quality: Float)
        throws(ImageManipulatorError) -> ImageFile
    {
        do {
            let directory = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
                .appendingPathComponent("crosstive-image-manipulator")
            try FileManager.default.createDirectory(
                at: directory, withIntermediateDirectories: true)
            let name = UUID().uuidString
            let file = directory.appendingPathComponent(
                format == .png ? "\(name).png" : "\(name).jpg")
            let data =
                format == .png
                ? UIImage(cgImage: image).pngData()
                : UIImage(cgImage: try onWhite(image)).jpegData(
                    compressionQuality: CGFloat(min(max(quality, 0), 1)))
            guard let data else { throw CocoaError(.fileWriteUnknown) }
            try data.write(to: file)
            return ImageFile(
                uri: file.absoluteString, width: UInt32(image.width), height: UInt32(image.height))
        } catch {
            throw .failed(message: error.localizedDescription)
        }
    }

    /// The picture over white where it is transparent, which a JPEG cannot be.
    private static func onWhite(_ image: CGImage) throws(ImageManipulatorError) -> CGImage {
        switch image.alphaInfo {
        case .none, .noneSkipFirst, .noneSkipLast: return image
        default:
            let area = CGRect(x: 0, y: 0, width: image.width, height: image.height)
            return try draw(area.size) { context in
                context.setFillColor(UIColor.white.cgColor)
                context.fill(area)
                UIImage(cgImage: image).draw(in: area)
            }
        }
    }
}
