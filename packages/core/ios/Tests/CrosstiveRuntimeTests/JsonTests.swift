import CrosstiveRuntime
import XCTest

final class JsonTests: XCTestCase {
    /// `depth` arrays, one inside the other, around a null.
    private func nested(_ depth: Int) -> Data {
        var bytes: [UInt8] = []
        for _ in 0..<depth {
            bytes += [5, 1, 0, 0, 0]
        }
        return Data(bytes + [0])
    }

    func testEveryShapeRoundTrips() throws {
        let value: Json = [
            "null": nil, "yes": true, "no": false, "한글 🙂": "값", "": 1e300, "int": 7,
            "list": [[], [:], [1.5, "a"]],
        ]
        XCTAssertEqual(try Json(wireData: value.wireData), value)
    }

    func testLayoutIsATagThenTheValue() throws {
        XCTAssertEqual(
            Array(([nil, true, "a"] as Json).wireData), [5, 3, 0, 0, 0, 0, 2, 4, 1, 0, 0, 0, 0x61])
        XCTAssertEqual(Array(Json.number(-0.0).wireData), [3, 0, 0, 0, 0, 0, 0, 0, 0x80])
        XCTAssertEqual(try Json(wireData: Json.number(-0.0).wireData).numberValue?.sign, .minus)
    }

    func testMalformedInputFails() throws {
        XCTAssertThrowsError(try Json(wireData: Data([7])))
        XCTAssertThrowsError(try Json(wireData: Data([3, 0])))
        XCTAssertNoThrow(try Json(wireData: nested(Json.maxDepth)))
        XCTAssertThrowsError(try Json(wireData: nested(Json.maxDepth + 1))) { error in
            XCTAssertEqual(
                (error as? WireError)?.description, "malformed wire data: JSON is nested too deep")
        }
        // A hostile depth fails before it can exhaust the stack.
        XCTAssertThrowsError(try Json(wireData: nested(1_000_000)))
    }

    func testAccessors() {
        let value: Json = ["name": "a", "items": [1, false]]
        XCTAssertEqual(value["name"]?.stringValue, "a")
        XCTAssertEqual(value["items"]?[0]?.numberValue, 1)
        XCTAssertEqual(value["items"]?[1]?.boolValue, false)
        XCTAssertNil(value["items"]?[2])
        XCTAssertNil(value["missing"])
        XCTAssertTrue(Json.null.isNull)
    }

    func testFoundationObjectsKeepBooleansApartFromNumbers() throws {
        let text =
            #"{"flag": true, "zero": 0, "one": 1, "off": false, "pi": 3.5, "none": null, "list": ["a", {}]}"#
        let parsed = try JSONSerialization.jsonObject(with: Data(text.utf8))
        let expected: Json = [
            "flag": true, "zero": 0, "one": 1, "off": false, "pi": 3.5, "none": nil,
            "list": ["a", [:]],
        ]
        XCTAssertEqual(Json(jsonObject: parsed), expected)

        // Swift values an SDK callback or a module might hand over.
        let swift: [String: Any] = [
            "flag": true, "count": 2, "ratio": Float(0.5), "name": "a", "list": [1, 2],
        ]
        XCTAssertEqual(
            Json(jsonObject: swift),
            ["flag": true, "count": 2, "ratio": 0.5, "name": "a", "list": [1, 2]])
        XCTAssertNil(Json(jsonObject: ["date": Date()]))
        XCTAssertNil(Json(jsonObject: [1: "a"]))

        let back = expected.jsonObject
        XCTAssertTrue(JSONSerialization.isValidJSONObject(back))
        XCTAssertEqual(Json(jsonObject: back), expected)
        let flag = (back as? [String: Any])?["flag"]
        XCTAssertTrue(flag is Bool)
    }
}
