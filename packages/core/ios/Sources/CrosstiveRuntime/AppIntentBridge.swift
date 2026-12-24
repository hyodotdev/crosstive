#if os(iOS)
    import Foundation

    /// Where the app's intents and the module that hands them to JavaScript
    /// meet. Xcode finds intents only in the app itself, so the build writes
    /// them there from `crosstive.json`. Both sides set their part while the
    /// app launches.
    public final class AppIntentBridge: @unchecked Sendable {
        public static let shared = AppIntentBridge()

        private init() {}

        // MARK: - What the module does

        /// Hands an intent to JavaScript and returns its answer. For one that
        /// opened the app it returns at once, with nothing.
        public var ask:
            @Sendable (_ intent: String, _ values: [String: Json], _ opensApp: Bool) async throws ->
                String = { _, _, _ in throw AppIntentRefusal("The app cannot do this now.") }

        /// What the user may choose from a list.
        public var choices: @Sendable (_ list: String) -> [AppIntentChoice] = { _ in [] }

        // MARK: - What the app knows

        /// The lists its intents name.
        public var lists: Set<String> = []

        /// Tells Siri that the choices changed.
        public var refresh: @Sendable () -> Void = {}

        /// Donates an intent. Throws `AppIntentRefusal` for values that do not
        /// fit, and returns `false` for a name it does not know.
        public var donate:
            @Sendable (_ intent: String, _ values: AppIntentValues) async throws -> Bool = {
                _, _ in false
            }

        /// Forgets the donations of an intent, or of all. Returns `false` for
        /// a name it does not know.
        public var forget: @Sendable (_ intent: String?) async throws -> Bool = { _ in false }
    }

    /// Something the user may choose in an intent.
    public struct AppIntentChoice: Codable, Sendable, Hashable {
        public let id: String
        public let title: String
        public let subtitle: String?
        public let synonyms: [String]
        public let symbol: String?

        public init(
            id: String, title: String, subtitle: String?, synonyms: [String], symbol: String?
        ) {
            self.id = id
            self.title = title
            self.subtitle = subtitle
            self.synonyms = synonyms
            self.symbol = symbol
        }

        /// Whether it is what the user said or typed.
        public func matches(_ text: String) -> Bool {
            ([title] + synonyms).contains { $0.localizedStandardContains(text) }
        }
    }

    /// Why an intent did not work, in words for the user.
    public struct AppIntentRefusal: LocalizedError {
        public let reason: String

        public init(_ reason: String) { self.reason = reason }

        public var errorDescription: String? { reason }
    }

    // Siri says this one.
    @available(iOS 16.0, *)
    extension AppIntentRefusal: CustomLocalizedStringResourceConvertible {
        public var localizedStringResource: LocalizedStringResource { "\(reason)" }
    }

    /// The values JavaScript gives an intent, as the types it takes.
    public struct AppIntentValues: Sendable {
        private let values: [String: Json]

        public init(_ values: [String: Json]) { self.values = values }

        public func text(_ name: String) throws -> String? {
            try read(name, "a text", \.stringValue)
        }

        public func number(_ name: String) throws -> Double? {
            try read(name, "a number", \.numberValue)
        }

        public func boolean(_ name: String) throws -> Bool? {
            try read(name, "true or false", \.boolValue)
        }

        public func date(_ name: String) throws -> Date? {
            try read(name, "milliseconds since 1970", \.numberValue)
                .map { Date(timeIntervalSince1970: $0 / 1000) }
        }

        public func choice(_ name: String, of list: String) throws -> AppIntentChoice? {
            guard let id = try text(name) else { return nil }
            guard let choice = AppIntentBridge.shared.choices(list).first(where: { $0.id == id })
            else { throw AppIntentRefusal("`\(name)` is \(id), which `\(list)` does not have.") }
            return choice
        }

        /// The value of a parameter that the intent cannot do without.
        public func required<Value>(_ name: String, _ value: Value?) throws -> Value {
            guard let value else { throw AppIntentRefusal("`\(name)` is missing.") }
            return value
        }

        private func read<Value>(
            _ name: String, _ kind: String, _ value: (Json) -> Value?
        ) throws -> Value? {
            guard let json = values[name], !json.isNull else { return nil }
            guard let value = value(json) else {
                throw AppIntentRefusal("`\(name)` must be \(kind).")
            }
            return value
        }
    }
#endif
