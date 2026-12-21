import UIKit

/// Turns a BlurHash into a small picture, as the format at blurha.sh describes it.
enum BlurHash {
    private static let digits = Array(
        "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz#$%*+,-.:;=?@[]^_{|}~"
            .utf8)
    private static let values: [UInt8: Int] = Dictionary(
        uniqueKeysWithValues: digits.enumerated().map { ($0.element, $0.offset) })
    // NSCache is thread-safe.
    nonisolated(unsafe) private static let cache = NSCache<NSString, UIImage>()

    /// The picture `hash` describes, `width` by `height` pixels, or nil when the hash is malformed.
    static func image(_ hash: String, width: Int, height: Int) -> UIImage? {
        let key = "\(hash)|\(width)|\(height)" as NSString
        if let cached = cache.object(forKey: key) { return cached }
        guard let pixels = decode(Array(hash.utf8), width: width, height: height),
            let provider = CGDataProvider(data: Data(pixels) as CFData),
            let picture = CGImage(
                width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 24,
                bytesPerRow: width * 3, space: CGColorSpaceCreateDeviceRGB(),
                bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.none.rawValue),
                provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent)
        else { return nil }
        let image = UIImage(cgImage: picture)
        cache.setObject(image, forKey: key)
        return image
    }

    static func clear() {
        cache.removeAllObjects()
    }

    /// RGB bytes, row by row.
    private static func decode(_ hash: [UInt8], width: Int, height: Int) -> [UInt8]? {
        guard hash.count >= 6, width > 0, height > 0, let size = number(hash[0..<1]),
            let quantized = number(hash[1..<2])
        else { return nil }
        let columns = size % 9 + 1
        let rows = size / 9 + 1
        guard hash.count == 4 + 2 * columns * rows, let dc = number(hash[2..<6]) else {
            return nil
        }
        let maximum = Double(quantized + 1) / 166
        var colors = [[linear(dc >> 16), linear((dc >> 8) & 255), linear(dc & 255)]]
        for index in 1..<(columns * rows) {
            let start = 4 + index * 2
            guard let ac = number(hash[start..<(start + 2)]) else { return nil }
            colors.append(
                [ac / (19 * 19), (ac / 19) % 19, ac % 19].map {
                    signedSquare(Double($0 - 9) / 9) * maximum
                })
        }
        var pixels = [UInt8](repeating: 0, count: width * height * 3)
        for y in 0..<height {
            for x in 0..<width {
                var rgb = [0.0, 0.0, 0.0]
                for row in 0..<rows {
                    let vertical = cos(Double.pi * Double(y * row) / Double(height))
                    for column in 0..<columns {
                        let basis =
                            cos(Double.pi * Double(x * column) / Double(width)) * vertical
                        let color = colors[column + row * columns]
                        for channel in 0..<3 { rgb[channel] += color[channel] * basis }
                    }
                }
                let offset = (y * width + x) * 3
                for channel in 0..<3 { pixels[offset + channel] = srgb(rgb[channel]) }
            }
        }
        return pixels
    }

    private static func number(_ text: ArraySlice<UInt8>) -> Int? {
        var value = 0
        for character in text {
            guard let digit = values[character] else { return nil }
            value = value * 83 + digit
        }
        return value
    }

    private static func linear(_ value: Int) -> Double {
        let v = Double(value) / 255
        return v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4)
    }

    private static func srgb(_ value: Double) -> UInt8 {
        let v = min(max(value, 0), 1)
        let encoded = v <= 0.003_130_8 ? v * 12.92 : 1.055 * pow(v, 1 / 2.4) - 0.055
        return UInt8(min(max(encoded * 255 + 0.5, 0), 255))
    }

    private static func signedSquare(_ value: Double) -> Double {
        value < 0 ? -(value * value) : value * value
    }
}
