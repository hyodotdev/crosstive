import CrosstiveRuntime
import XCTest

final class WireTests: XCTestCase {
    /// Writes `value`, reads it back, and checks the bytes in between.
    private func roundTrip<T: Wire & Equatable>(_ value: T, bytes: [UInt8]? = nil) throws {
        let data = value.wireData
        if let bytes {
            XCTAssertEqual(Array(data), bytes)
        }
        XCTAssertEqual(try T(wireData: data), value)
    }

    private func assertFails<T: Wire>(_ type: T.Type, _ bytes: [UInt8], _ reason: String) {
        XCTAssertThrowsError(try T(wireData: Data(bytes))) { error in
            XCTAssertEqual((error as? WireError)?.description, "malformed wire data: \(reason)")
        }
    }

    func testNumbersAreLittleEndian() throws {
        try roundTrip(true, bytes: [1])
        try roundTrip(Int8.min, bytes: [0x80])
        try roundTrip(0x1234 as UInt16, bytes: [0x34, 0x12])
        try roundTrip(-2 as Int32, bytes: [0xFE, 0xFF, 0xFF, 0xFF])
        try roundTrip(UInt64.max, bytes: Array(repeating: 0xFF, count: 8))
        try roundTrip(1.5 as Float, bytes: [0, 0, 0xC0, 0x3F])
        try roundTrip(-0.0 as Double, bytes: [0, 0, 0, 0, 0, 0, 0, 0x80])
    }

    func testStringsAndBytesCarryAByteLength() throws {
        try roundTrip("", bytes: [0, 0, 0, 0])
        try roundTrip("né", bytes: [3, 0, 0, 0, 0x6E, 0xC3, 0xA9])
        try roundTrip("한글 🙂")
        try roundTrip(Data([0, 255, 7]), bytes: [3, 0, 0, 0, 0, 255, 7])
    }

    func testOptionsListsAndMaps() throws {
        try roundTrip(String?.none, bytes: [0])
        try roundTrip(Optional("a"), bytes: [1, 1, 0, 0, 0, 0x61])
        try roundTrip([Int32](), bytes: [0, 0, 0, 0])
        try roundTrip([1, 2] as [UInt8], bytes: [2, 0, 0, 0, 1, 2])
        try roundTrip([[String?]]([["a", nil], []]))
        try roundTrip(["a": 1, "b": 2] as [String: Int64])
        try roundTrip(
            ["k": [1.5]] as [String: [Double]],
            bytes: [
                1, 0, 0, 0, 1, 0, 0, 0, 0x6B, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xF8, 0x3F,
            ])
    }

    func testAReaderWorksOnASliceOfABuffer() throws {
        let buffer = Data([9, 9]) + (7 as UInt16).wireData
        XCTAssertEqual(try UInt16(wireData: buffer.dropFirst(2)), 7)
    }

    func testDamagedBuffersFailInsteadOfReadingOutOfBounds() {
        assertFails(Int32.self, [1, 2], "buffer ended early")
        assertFails(String.self, [5, 0, 0, 0, 0x61], "buffer ended early")
        assertFails([UInt64].self, [0xFF, 0xFF, 0xFF, 0xFF], "count exceeds the buffer")
        assertFails([UInt64].self, [2, 0, 0, 0, 1, 0], "buffer ended early")
        assertFails(String.self, [1, 0, 0, 0, 0xFF], "string is not UTF-8")
        assertFails(Bool.self, [2], "bool is not 0 or 1")
        assertFails(Int32?.self, [2], "option tag is not 0 or 1")
        assertFails(UInt8.self, [1, 2], "bytes left after the value")
    }
}
