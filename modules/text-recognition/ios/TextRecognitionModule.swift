import Foundation
import Vision

/// The Swift implementation of the TextRecognition module.
final class TextRecognitionModule: TextRecognitionSpec {
    init() {}

    func read(uri: String, options: ReadOptions?) async throws(TextRecognitionError)
        -> RecognizedText
    {
        // Later calls of the module do not wait while the file is read.
        await Task.yield()
        let known = Reader.languages
        // An empty list names none, as if it were left out.
        let asked = options?.languages ?? []
        var languages = Tongues.matching(
            asked.isEmpty ? Locale.preferredLanguages : asked, in: known)
        if languages.isEmpty {
            guard asked.isEmpty else { throw .unknownLanguage }
            // None of the device's languages, so whatever the system starts with.
            languages = Array(known.prefix(1))
        }
        guard let url = URL(string: uri), url.isFileURL, let picture = Picture(url) else {
            throw .imageUnreadable
        }
        do {
            let lines = try await Reader.read(picture, languages: languages)
            return RecognizedText(text: lines.map(\.text).joined(separator: "\n"), lines: lines)
        } catch {
            throw .failed(message: error.localizedDescription)
        }
    }

    func languages() async -> [String] {
        Reader.languages
    }
}

/// Matches the languages an app names with those the system reads.
enum Tongues {
    /// The languages of `known` that `wanted` stands for, in its order.
    static func matching(_ wanted: [String], in known: [String]) -> [String] {
        var found: [String] = []
        for tag in wanted {
            let candidates = known.filter { main($0) == main(tag) }
            // `pt-PT` is better than `pt-BR` for a user in Portugal.
            let best = candidates.first { $0.caseInsensitiveCompare(tag) == .orderedSame }
            if let match = best ?? candidates.first, !found.contains(match) { found.append(match) }
        }
        return found
    }

    /// The language, with the script for one that is written in two, such as Chinese.
    private static func main(_ tag: String) -> String {
        let locale = NSLocale(localeIdentifier: tag)
        func part(_ key: NSLocale.Key) -> String? { locale.object(forKey: key) as? String }
        let language = part(.languageCode)?.lowercased() ?? tag.lowercased()
        guard language == "zh" || language == "yue" else { return language }
        if let script = part(.scriptCode) { return "\(language)-\(script)" }
        let country = part(.countryCode) ?? ""
        let isTraditional =
            language == "yue" ? country != "CN" : ["TW", "HK", "MO"].contains(country)
        return "\(language)-\(isTraditional ? "Hant" : "Hans")"
    }
}
