import Foundation

extension Transcript {
    /// Two lines of a subtitle.
    private static let longestLine = 84
    private static let pauseMs = 800.0

    init(_ hearing: Hearing) {
        var lines: [TimedText] = []
        var isOpen = false
        for word in hearing.words {
            if isOpen, let line = lines.last, word.startMs - line.endMs < Self.pauseMs,
                line.text.count + word.text.count <= Self.longestLine
            {
                lines[lines.count - 1].text += word.text
                lines[lines.count - 1].endMs = word.endMs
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
        text.trimmed.isEmpty ? nil : TimedText(text: text.trimmed, startMs: startMs, endMs: endMs)
    }
}

extension String {
    fileprivate var trimmed: String { trimmingCharacters(in: .whitespacesAndNewlines) }
}
