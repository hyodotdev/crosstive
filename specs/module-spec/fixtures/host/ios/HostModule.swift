import AVFoundation
import Foundation

/// Generator fixture: the Swift implementation of the Host module.
final class HostModule: HostSpec {
    /// How often `tick` emits, in nanoseconds.
    private static let tickInterval: UInt64 = 20_000_000

    init() {}

    func ping() {}

    func add(a: Double, b: Double) -> Double { a + b }

    func echoBool(value: Bool) -> Bool { value }

    func echoI8(value: Int8) -> Int8 { value }

    func echoI16(value: Int16) -> Int16 { value }

    func echoI32(value: Int32) -> Int32 { value }

    func echoI64(value: Int64) -> Int64 { value }

    func echoU8(value: UInt8) -> UInt8 { value }

    func echoU16(value: UInt16) -> UInt16 { value }

    func echoU32(value: UInt32) -> UInt32 { value }

    func echoU64(value: UInt64) -> UInt64 { value }

    func echoF32(value: Float) -> Float { value }

    func echoString(value: String) -> String { value }

    func xorBytes(value: Data, key: UInt8) -> Data {
        var result = value
        result.withUnsafeMutableBytes { bytes in
            for index in bytes.indices { bytes[index] ^= key }
        }
        return result
    }

    func echoOption(value: String?) -> String? { value }

    func echoList(value: [Int32]) -> [Int32] { value }

    func echoMap(value: [String: Double]) -> [String: Double] { value }

    func echoProfile(value: Profile) -> Profile { value }

    func echoShape(value: Shape) -> Shape { value }

    func echoColor(value: Color) -> Color { value }

    func fail(code: Int32) throws(HostError) -> Int32 {
        switch code {
        case 1: throw .notReady
        case 2: throw .rejected(reason: "the fixture rejects code 2", requested: code)
        default: return code
        }
    }

    func delayedAdd(a: Double, b: Double, delayMs: UInt32) async -> Double {
        try? await Task.sleep(nanoseconds: UInt64(delayMs) * 1_000_000)
        return a + b
    }

    func delayedProfile(value: Profile) async -> Profile { value }

    func failLater(code: Int32) async throws(HostError) -> Int32 {
        try fail(code: code)
    }

    func tick() -> AsyncStream<Tick> {
        AsyncStream { continuation in
            let source = Task {
                var count: UInt32 = 0
                while !Task.isCancelled {
                    count += 1
                    continuation.yield(Tick(count: count, label: String(count)))
                    try? await Task.sleep(nanoseconds: Self.tickInterval)
                }
            }
            continuation.onTermination = { _ in source.cancel() }
        }
    }

    func bundleIdIOS() -> String {
        Bundle.main.bundleIdentifier ?? ""
    }

    func hasCamera() -> Bool {
        // Apple TV reaches a camera only through Continuity, from tvOS 17.
        guard #available(tvOS 17.0, *) else { return false }
        return AVCaptureDevice.default(for: .video) != nil
    }
}
