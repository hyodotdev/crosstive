import AVFoundation
import Vision

extension BarcodeFormat: CaseIterable {
    public static let allCases: [BarcodeFormat] = [
        .qr, .aztec, .dataMatrix, .pdf417, .ean13, .ean8, .upcE, .code128, .code39, .code93, .itf,
        .codabar,
    ]

    // The systems have no UPC-A of their own: they read one as an EAN-13 that starts with 0.

    /// What the camera calls it.
    var metadataTypes: [AVMetadataObject.ObjectType] {
        switch self {
        case .qr: return [.qr]
        case .aztec: return [.aztec]
        case .dataMatrix: return [.dataMatrix]
        case .pdf417: return [.pdf417]
        case .ean13: return [.ean13]
        case .ean8: return [.ean8]
        case .upcE: return [.upce]
        case .code128: return [.code128]
        case .code39: return [.code39]
        case .code93: return [.code93]
        case .itf: return [.interleaved2of5, .itf14]
        case .codabar:
            guard #available(iOS 15.4, *) else { return [] }
            return [.codabar]
        }
    }

    /// What Vision calls it from iOS 18.
    @available(iOS 18.0, *)
    var visionSymbologies: [BarcodeSymbology] {
        switch self {
        case .qr: [.qr]
        case .aztec: [.aztec]
        case .dataMatrix: [.dataMatrix]
        case .pdf417: [.pdf417]
        case .ean13: [.ean13]
        case .ean8: [.ean8]
        case .upcE: [.upce]
        case .code128: [.code128]
        case .code39: [.code39]
        case .code93: [.code93]
        case .itf: [.i2of5, .itf14]
        case .codabar: [.codabar]
        }
    }

    /// What Vision calls it before iOS 18.
    var legacySymbologies: [VNBarcodeSymbology] {
        switch self {
        case .qr: [.qr]
        case .aztec: [.aztec]
        case .dataMatrix: [.dataMatrix]
        case .pdf417: [.pdf417]
        case .ean13: [.ean13]
        case .ean8: [.ean8]
        case .upcE: [.upce]
        case .code128: [.code128]
        case .code39: [.code39]
        case .code93: [.code93]
        case .itf: [.i2of5, .itf14]
        case .codabar: [.codabar]
        }
    }
}

extension BarcodeBounds {
    init(_ rect: CGRect) {
        self.init(x: rect.minX, y: rect.minY, width: rect.width, height: rect.height)
    }
}

/// Reports a code once while it stays, and again after it was gone for a second.
struct Sightings {
    private struct Code: Hashable {
        let format: BarcodeFormat
        let value: String
    }

    private var seen: [Code: TimeInterval] = [:]

    /// Whether the code is new at `now`, in seconds of a clock that never goes back.
    mutating func isNew(_ format: BarcodeFormat, _ value: String, at now: TimeInterval) -> Bool {
        seen = seen.filter { now - $0.value < 1 }
        return seen.updateValue(now, forKey: Code(format: format, value: value)) == nil
    }
}
