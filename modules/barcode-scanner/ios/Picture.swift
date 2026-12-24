import ImageIO
import Vision

/// A picture from a file, turned the way it is shown.
struct Picture: Sendable {
    /// Codes stay readable at this size, and a larger picture would take hundreds of megabytes.
    private static let longestSide = 4096

    private let image: CGImage
    /// Pixels of the file for one pixel of `image`.
    private let scale: Double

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
        scale = Double(max(width, height)) / Double(max(image.width, image.height))
    }

    /// iOS 15 and the simulator report every line they read across the bars of one code.
    private static var reportsLines: Bool {
        #if !targetEnvironment(simulator)
            if #available(iOS 16.0, *) { return false }
        #endif
        return true
    }

    func barcodes(_ formats: [BarcodeFormat]) async throws -> [Barcode] {
        var found: [Barcode] = []
        for code in try await detect(formats) {
            // One code can come under two of the system's names, as interleaved 2 of 5 and ITF-14.
            let known = found.firstIndex {
                $0.value == code.value && $0.format == code.format
                    && ($0.bounds.overlaps(code.bounds)
                        || Self.reportsLines && code.format.hasBars)
            }
            if let known {
                found[known].bounds.join(code.bounds)
            } else {
                found.append(code)
            }
        }
        return found
    }

    private func detect(_ formats: [BarcodeFormat]) async throws -> [Barcode] {
        #if !targetEnvironment(simulator)
            if #available(iOS 18.0, *) {
                var request = DetectBarcodesRequest()
                request.symbologies = formats.flatMap(\.visionSymbologies)
                return try await request.perform(on: image).compactMap { code in
                    barcode(
                        formats.first { $0.visionSymbologies.contains(code.symbology) },
                        code.payloadString, code.boundingBox.cgRect)
                }
            }
        #endif
        // It works until it is done, so it must not hold up the thread of a task.
        return try await withCheckedThrowingContinuation { continuation in
            DispatchQueue.global(qos: .userInitiated).async {
                let request = VNDetectBarcodesRequest()
                #if targetEnvironment(simulator)
                    // The simulator finds no code with a newer revision or without this flag.
                    request.revision = VNDetectBarcodesRequestRevision2
                    request.usesCPUOnly = true
                #endif
                request.symbologies = formats.flatMap(\.legacySymbologies)
                continuation.resume(
                    with: Result {
                        try VNImageRequestHandler(cgImage: image).perform([request])
                        return (request.results ?? []).compactMap { code in
                            barcode(
                                formats.first { $0.legacySymbologies.contains(code.symbology) },
                                code.payloadStringValue, code.boundingBox)
                        }
                    })
            }
        }
    }

    /// `box` is a part of the picture between 0 and 1, from its bottom left corner.
    private func barcode(_ format: BarcodeFormat?, _ value: String?, _ box: CGRect) -> Barcode? {
        guard let format, let value else { return nil }
        let width = Double(image.width) * scale
        let height = Double(image.height) * scale
        return Barcode(
            value: value, format: format,
            bounds: BarcodeBounds(
                x: box.minX * width, y: (1 - box.maxY) * height,
                width: box.width * width, height: box.height * height))
    }
}

extension BarcodeFormat {
    fileprivate var hasBars: Bool { ![.qr, .aztec, .dataMatrix, .pdf417].contains(self) }
}

extension BarcodeBounds {
    private var rect: CGRect { CGRect(x: x, y: y, width: width, height: height) }

    fileprivate func overlaps(_ other: BarcodeBounds) -> Bool { rect.intersects(other.rect) }

    fileprivate mutating func join(_ other: BarcodeBounds) { self = .init(rect.union(other.rect)) }
}
