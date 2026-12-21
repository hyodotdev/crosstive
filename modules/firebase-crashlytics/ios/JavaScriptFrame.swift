import Foundation

/// One frame of a JavaScript `stack` text.
struct JavaScriptFrame: Equatable {
    var function: String
    var file: String
    var line: Int?
    var column: Int?

    /// The function, with the column a source map needs: a release bundle is one line.
    var symbol: String {
        guard let column else { return function }
        return "\(function) (column \(column))"
    }
}

/// Reads the frames of a Hermes, V8 or JavaScriptCore `stack` text, top first.
/// Lines that are no frame, such as the message, are skipped.
func javaScriptFrames(_ stack: String) -> [JavaScriptFrame] {
    stack.split(whereSeparator: \.isNewline).compactMap { line in
        let text = line.trimmingCharacters(in: .whitespaces)
        // Hermes and V8: `at name (location)` or `at location`.
        if text.hasPrefix("at ") {
            let rest = text.dropFirst(3)
            if rest.hasSuffix(")"), let open = rest.range(of: " (", options: .backwards) {
                let location = rest[open.upperBound..<rest.index(before: rest.endIndex)]
                return javaScriptFrame(String(rest[..<open.lowerBound]), String(location))
            }
            return javaScriptFrame("", String(rest))
        }
        // JavaScriptCore: `name@location`. The message can hold an `@` too, so a
        // frame must name a line or native code.
        guard let at = text.firstIndex(of: "@") else { return nil }
        let frame = javaScriptFrame(
            String(text[..<at]), String(text[text.index(after: at)...]))
        return frame.line != nil || frame.file == "[native code]" ? frame : nil
    }
}

/// A frame from a function name and a `file:line:column` location.
private func javaScriptFrame(_ function: String, _ location: String) -> JavaScriptFrame {
    var file = Substring(location)
    if file.hasPrefix("address at ") { file = file.dropFirst("address at ".count) }
    var numbers: [Int] = []
    while numbers.count < 2, let colon = file.lastIndex(of: ":"),
        let number = Int(file[file.index(after: colon)...]), number >= 0
    {
        numbers.insert(number, at: 0)
        file = file[..<colon]
    }
    return JavaScriptFrame(
        function: function.isEmpty ? "<anonymous>" : function,
        file: String(file),
        line: numbers.first,
        column: numbers.count == 2 ? numbers[1] : nil
    )
}
