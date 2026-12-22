import Foundation

extension Transcript {
    /// Two lines of a subtitle.
    private static let longestLine = 84
    private static let pause = 0.8

    init(_ hearing: Hearing) {
        var lines: [TimedText] = []
        var isOpen = false
        for word in hearing.words {
            if isOpen, let line = lines.last, word.start - line.end < Self.pause,
                line.text.count + word.text.count <= Self.longestLine
            {
                lines[lines.count - 1].text += word.text
                lines[lines.count - 1].end = word.end
            } else {
                lines.append(word)
            }
            isOpen = word.text.trimmed.last.map { !".?!。？！".contains($0) } ?? isOpen
        }
        self.init(
            text: hearing.text.trimmed, lines: lines.compactMap(\.trimmed),
            words: hearing.words.compactMap(\.trimmed))
    }
}

extension TimedText {
    /// `nil` for a space alone.
    fileprivate var trimmed: TimedText? {
        text.trimmed.isEmpty ? nil : TimedText(text: text.trimmed, start: start, end: end)
    }
}

extension String {
    fileprivate var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }
}
