import Foundation

/// A JSON value, the spec type `crosstive::Json`: what a member takes or
/// returns when the spec does not fix its shape.
///
/// Numbers are `Double`, as in JavaScript: an integer beyond 2^53 loses
/// precision, and JavaScript receives a NaN or an infinity as `null`.
public enum Json: Sendable, Hashable {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case array([Json])
    case object([String: Json])

    /// Arrays and objects nest at most this deep on the way in or out.
    public static let maxDepth = 128

    public var isNull: Bool { self == .null }

    public var boolValue: Bool? {
        guard case .bool(let value) = self else { return nil }
        return value
    }

    public var numberValue: Double? {
        guard case .number(let value) = self else { return nil }
        return value
    }

    public var stringValue: String? {
        guard case .string(let value) = self else { return nil }
        return value
    }

    public var arrayValue: [Json]? {
        guard case .array(let value) = self else { return nil }
        return value
    }

    public var objectValue: [String: Json]? {
        guard case .object(let value) = self else { return nil }
        return value
    }

    /// The value under `key` of an object, or `nil`.
    public subscript(key: String) -> Json? { objectValue?[key] }

    /// The item at `index` of an array, or `nil`.
    public subscript(index: Int) -> Json? {
        guard let items = arrayValue, items.indices.contains(index) else { return nil }
        return items[index]
    }
}

extension Json: ExpressibleByNilLiteral, ExpressibleByBooleanLiteral, ExpressibleByIntegerLiteral,
    ExpressibleByFloatLiteral, ExpressibleByStringLiteral, ExpressibleByArrayLiteral,
    ExpressibleByDictionaryLiteral
{
    public init(nilLiteral: ()) { self = .null }
    public init(booleanLiteral value: Bool) { self = .bool(value) }
    public init(integerLiteral value: Int) { self = .number(Double(value)) }
    public init(floatLiteral value: Double) { self = .number(value) }
    public init(stringLiteral value: String) { self = .string(value) }
    public init(arrayLiteral elements: Json...) { self = .array(elements) }

    /// Of two equal keys the last one wins, as in `JSON.parse`.
    public init(dictionaryLiteral elements: (String, Json)...) {
        self = .object(Dictionary(elements, uniquingKeysWith: { _, last in last }))
    }
}

// Foundation objects, for the SDKs that take `[String: Any]`.
extension Json {
    /// Converts what `JSONSerialization` gives or an SDK returns: `NSNull`,
    /// `NSNumber` (a boolean one becomes `.bool`), `String`, arrays, and
    /// dictionaries with string keys. Returns `nil` when `value` holds
    /// anything else.
    public init?(jsonObject value: Any) {
        switch value {
        case let value as Json:
            self = value
        case is NSNull:
            self = .null
        case let value as String:
            self = .string(value)
        case let value as NSNumber:
            // `as? Bool` would also match the numbers 0 and 1.
            self =
                CFGetTypeID(value) == CFBooleanGetTypeID()
                ? .bool(value.boolValue) : .number(value.doubleValue)
        case let value as [Any]:
            var items: [Json] = []
            items.reserveCapacity(value.count)
            for item in value {
                guard let item = Json(jsonObject: item) else { return nil }
                items.append(item)
            }
            self = .array(items)
        case let value as [String: Any]:
            var entries: [String: Json] = [:]
            entries.reserveCapacity(value.count)
            for (key, item) in value {
                guard let item = Json(jsonObject: item) else { return nil }
                entries[key] = item
            }
            self = .object(entries)
        default:
            return nil
        }
    }

    /// The value as `JSONSerialization` would give it: `NSNull`, `Bool`,
    /// `Double`, `String`, `[Any]`, or `[String: Any]`.
    public var jsonObject: Any {
        switch self {
        case .null: return NSNull()
        case .bool(let value): return value
        case .number(let value): return value
        case .string(let value): return value
        case .array(let items): return items.map(\.jsonObject)
        case .object(let entries): return entries.mapValues(\.jsonObject)
        }
    }
}

// One tag byte, then the value: see `crates/crosstive-runtime/src/wire.rs`.
extension Json: Wire {
    private enum Tag: UInt8 {
        case null, `false`, `true`, number, string, array, object
    }

    public init(from reader: inout WireReader) throws {
        try self.init(from: &reader, depth: Json.maxDepth)
    }

    /// `depth` is how many more arrays or objects may open.
    private init(from reader: inout WireReader, depth: Int) throws {
        guard let tag = Tag(rawValue: try reader.readInteger()) else {
            throw WireError("unknown JSON tag")
        }
        switch tag {
        case .null: self = .null
        case .false: self = .bool(false)
        case .true: self = .bool(true)
        case .number: self = .number(try Double(from: &reader))
        case .string: self = .string(try String(from: &reader))
        case .array:
            guard depth > 0 else { throw WireError("JSON is nested too deep") }
            let count = try reader.readCount()
            var items: [Json] = []
            items.reserveCapacity(count)
            for _ in 0..<count {
                items.append(try Json(from: &reader, depth: depth - 1))
            }
            self = .array(items)
        case .object:
            guard depth > 0 else { throw WireError("JSON is nested too deep") }
            let count = try reader.readCount()
            var entries = [String: Json](minimumCapacity: count)
            for _ in 0..<count {
                let key = try String(from: &reader)
                entries[key] = try Json(from: &reader, depth: depth - 1)
            }
            self = .object(entries)
        }
    }

    public func write(to writer: inout WireWriter) {
        switch self {
        case .null:
            writer.write(integer: Tag.null.rawValue)
        case .bool(let value):
            writer.write(integer: (value ? Tag.true : Tag.false).rawValue)
        case .number(let value):
            writer.write(integer: Tag.number.rawValue)
            value.write(to: &writer)
        case .string(let value):
            writer.write(integer: Tag.string.rawValue)
            value.write(to: &writer)
        case .array(let items):
            writer.write(integer: Tag.array.rawValue)
            items.write(to: &writer)
        case .object(let entries):
            writer.write(integer: Tag.object.rawValue)
            entries.write(to: &writer)
        }
    }
}
