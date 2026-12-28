import CrosstiveRuntime
import Foundation
import NaturalLanguage

#if canImport(Translation)
    import Translation
#endif

/// The Swift implementation of the Translator module.
final class TranslatorModule: TranslatorSpec {
    init() {}

    func translate(text: String, options: TranslateOptions?) async throws(TranslatorError)
        -> String
    {
        try await translateAll(texts: [text], options: options)[0]
    }

    func translateAll(texts: [String], options: TranslateOptions?)
        async throws(TranslatorError) -> [String]
    {
        // The system fails on a text without a word.
        let filled = texts.indices.filter { index in
            texts[index].contains(where: \.isLetter)
        }
        guard !filled.isEmpty else { return texts }
        let words = filled.map { texts[$0] }
        guard
            let from = options?.from
                ?? Tongue.guesses(for: words.joined(separator: "\n")).first?.language
        else { throw .unknownLanguage }
        let to = options?.to ?? Locale.preferredLanguages.first ?? "en"
        guard !Tongue.isSame(from, to) else { return texts }
        guard #available(iOS 18.0, *) else { throw .unavailable }
        var result = texts
        for (index, text) in zip(filled, try await SystemTranslator.translate(words, from, to)) {
            result[index] = text
        }
        return result
    }

    func identify(text: String) async throws(TranslatorError) -> [LanguageGuess] {
        Tongue.guesses(for: text)
    }

    func languages() async throws(TranslatorError) -> [String] {
        guard #available(iOS 18.0, *) else { return [] }
        return await SystemTranslator.languages()
    }

    func availability(from: String, to: String) async throws(TranslatorError)
        -> TranslatorAvailability
    {
        guard #available(iOS 18.0, *) else { return .unsupported }
        return await SystemTranslator.availability(from, to)
    }

    func prepare(from: String, to: String) async throws(TranslatorError) {
        guard #available(iOS 18.0, *) else { throw .unavailable }
        try await SystemTranslator.prepare(from, to)
    }

    func javaScriptStopped() {
        if #available(iOS 18.0, *) { SystemTranslator.reloads.add() }
    }
}

/// What a language tag means.
enum Tongue {
    /// The languages `text` may be in, the likeliest first.
    static func guesses(for text: String) -> [LanguageGuess] {
        guard text.contains(where: \.isLetter) else { return [] }
        let recognizer = NLLanguageRecognizer()
        recognizer.processString(text)
        return recognizer.languageHypotheses(withMaximum: 5)
            .filter { $0.key != .undetermined && $0.value >= 0.01 }
            .sorted { $0.value > $1.value }
            .map { LanguageGuess(language: $0.key.rawValue, confidence: $0.value) }
    }

    /// Whether two tags are one written language, such as `en` and `en-GB`.
    static func isSame(_ one: String, _ other: String) -> Bool { written(one) == written(other) }

    private static func written(_ tag: String) -> String {
        let locale = NSLocale(localeIdentifier: tag)
        func part(_ key: NSLocale.Key) -> String? { locale.object(forKey: key) as? String }
        let language = part(.languageCode)?.lowercased() ?? tag.lowercased()
        if let script = part(.scriptCode) { return "\(language)-\(script)" }
        guard language == "zh" else { return language }
        return ["TW", "HK", "MO"].contains(part(.countryCode) ?? "") ? "zh-Hant" : "zh-Hans"
    }
}
