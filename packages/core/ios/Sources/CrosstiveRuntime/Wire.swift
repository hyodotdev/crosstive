import Foundation

/// A buffer did not hold what the generated reader expected.
public struct WireError: Error, CustomStringConvertible {
    public let description: String

    public init(_ reason: String) {
        description = "malformed wire data: \(reason)"
    }
}

/// Appends values to a byte buffer in the wire format.
///
/// The format is documented in `crates/crosstive-runtime/src/wire.rs`.
public struct WireWriter {
    public private(set) var data = Data()

    public init() {}

    public mutating func write<T: FixedWidthInteger>(integer value: T) {
        withUnsafeBytes(of: value.littleEndian) { data.append(contentsOf: $0) }
    }

    /// Writes a length or count.
    public mutating func write(count: Int) {
        write(integer: UInt32(count))
    }

    public mutating func write(bytes: Data) {
        write(count: bytes.count)
        data.append(bytes)
    }
}

/// Reads values from a byte buffer in the order they were written.
public struct WireReader {
    private let data: Data
    private var offset: Data.Index

    public init(_ data: Data) {
        self.data = data
        offset = data.startIndex
    }

    private var remaining: Int { data.endIndex - offset }

    public mutating func take(_ count: Int) throws -> Data {
        guard count <= remaining else { throw WireError("buffer ended early") }
        defer { offset += count }
        return data[offset..<offset + count]
    }

    public mutating func readInteger<T: FixedWidthInteger>() throws -> T {
        var value = T.zero
        let bytes = try take(MemoryLayout<T>.size)
        withUnsafeMutableBytes(of: &value) { $0.copyBytes(from: bytes) }
        return T(littleEndian: value)
    }

    /// Reads a count and checks the buffer can hold that many items.
    public mutating func readCount() throws -> Int {
        let count = Int(try readInteger() as UInt32)
        guard count <= remaining else { throw WireError("count exceeds the buffer") }
        return count
    }

    public mutating func readBytes() throws -> Data {
        let count = Int(try readInteger() as UInt32)
        return Data(try take(count))
    }

    /// Fails when bytes remain: the two sides disagree about the type.
    public func finish() throws {
        guard remaining == 0 else { throw WireError("bytes left after the value") }
    }
}

/// A value that crosses the native boundary in the wire format. Generated
/// code conforms every record, enum, and error of a spec.
public protocol Wire {
    init(from reader: inout WireReader) throws
    func write(to writer: inout WireWriter)
}

extension Bool: Wire {
    public init(from reader: inout WireReader) throws {
        switch try reader.readInteger() as UInt8 {
        case 0: self = false
        case 1: self = true
        default: throw WireError("bool is not 0 or 1")
        }
    }

    public func write(to writer: inout WireWriter) {
        writer.write(integer: self ? 1 : 0 as UInt8)
    }
}

extension FixedWidthInteger {
    public init(from reader: inout WireReader) throws {
        self = try reader.readInteger()
    }

    public func write(to writer: inout WireWriter) {
        writer.write(integer: self)
    }
}

extension Int8: Wire {}
extension Int16: Wire {}
extension Int32: Wire {}
extension Int64: Wire {}
extension UInt8: Wire {}
extension UInt16: Wire {}
extension UInt32: Wire {}
extension UInt64: Wire {}

extension Float: Wire {
    public init(from reader: inout WireReader) throws {
        self.init(bitPattern: try reader.readInteger())
    }

    public func write(to writer: inout WireWriter) {
        writer.write(integer: bitPattern)
    }
}

extension Double: Wire {
    public init(from reader: inout WireReader) throws {
        self.init(bitPattern: try reader.readInteger())
    }

    public func write(to writer: inout WireWriter) {
        writer.write(integer: bitPattern)
    }
}

extension String: Wire {
    public init(from reader: inout WireReader) throws {
        guard let text = String(data: try reader.readBytes(), encoding: .utf8) else {
            throw WireError("string is not UTF-8")
        }
        self = text
    }

    public func write(to writer: inout WireWriter) {
        writer.write(bytes: Data(utf8))
    }
}

extension Data: Wire {
    public init(from reader: inout WireReader) throws {
        self = try reader.readBytes()
    }

    public func write(to writer: inout WireWriter) {
        writer.write(bytes: self)
    }
}

extension Optional: Wire where Wrapped: Wire {
    public init(from reader: inout WireReader) throws {
        switch try reader.readInteger() as UInt8 {
        case 0: self = nil
        case 1: self = try Wrapped(from: &reader)
        default: throw WireError("option tag is not 0 or 1")
        }
    }

    public func write(to writer: inout WireWriter) {
        guard let value = self else {
            writer.write(integer: 0 as UInt8)
            return
        }
        writer.write(integer: 1 as UInt8)
        value.write(to: &writer)
    }
}

extension Array: Wire where Element: Wire {
    public init(from reader: inout WireReader) throws {
        let count = try reader.readCount()
        self.init()
        reserveCapacity(count)
        for _ in 0..<count {
            append(try Element(from: &reader))
        }
    }

    public func write(to writer: inout WireWriter) {
        writer.write(count: count)
        for item in self {
            item.write(to: &writer)
        }
    }
}

extension Dictionary: Wire where Key == String, Value: Wire {
    public init(from reader: inout WireReader) throws {
        let count = try reader.readCount()
        self.init(minimumCapacity: count)
        for _ in 0..<count {
            let key = try String(from: &reader)
            self[key] = try Value(from: &reader)
        }
    }

    public func write(to writer: inout WireWriter) {
        writer.write(count: count)
        for (key, value) in self {
            key.write(to: &writer)
            value.write(to: &writer)
        }
    }
}

extension Wire {
    /// The value alone in a wire buffer.
    public var wireData: Data {
        var writer = WireWriter()
        write(to: &writer)
        return writer.data
    }

    /// Reads a buffer that holds exactly one value.
    public init(wireData: Data) throws {
        var reader = WireReader(wireData)
        try self.init(from: &reader)
        try reader.finish()
    }
}
