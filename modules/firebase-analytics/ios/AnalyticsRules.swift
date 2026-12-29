import CrosstiveRuntime
import Foundation

/// Google's collection limits, which the SDK enforces by dropping data without an error.
/// `android/AnalyticsRules.kt` holds the same rules and messages; change both.
enum AnalyticsRules {
    private static let nameLimit = 40
    private static let userPropertyNameLimit = 24
    private static let userPropertyValueLimit = 36
    private static let textLimit = 100
    private static let parameterLimit = 25
    private static let userIDLimit = 256
    private static let itemLimit = 200
    private static let items = "items"

    private static let reservedPrefixes = ["firebase_", "google_", "ga_"]

    /// The names both SDKs reserve for events they log themselves.
    private static let reservedEvents = Set(
        """
        ad_activeview ad_click ad_exposure ad_query ad_reward adunit_exposure app_background
        app_clear_data app_exception app_remove app_store_refund app_store_subscription_cancel
        app_store_subscription_convert app_store_subscription_renew app_update app_upgrade
        dynamic_link_app_open dynamic_link_app_update dynamic_link_first_open error first_open
        first_visit notification_dismiss notification_foreground notification_open
        notification_receive os_update session_start session_start_with_rollout user_engagement
        """.split(whereSeparator: \.isWhitespace).map(String.init))

    private static let reservedUserProperties: Set = [
        "first_open_time", "last_deep_link_referrer", "user_id",
    ]

    /// The parameters of the event `name`; a `null` value leaves the parameter out.
    static func event(_ name: String, _ params: [String: Json]) throws(FirebaseAnalyticsError)
        -> [String: Any]
    {
        try checkName(name, "event name", limit: nameLimit)
        if reservedEvents.contains(name) {
            throw .invalidInput(message: "`\(name)` is an event name Analytics reserves.")
        }
        var parameters: [String: Any] = [:]
        for (key, value) in params {
            try checkName(key, "parameter name", limit: nameLimit)
            if key == items, case .array(let list) = value {
                parameters[key] = try itemList(list)
            } else {
                parameters[key] = try scalar(key, value)
            }
        }
        try checkCount(parameters.count, "An event")
        return parameters
    }

    static func screen(_ name: String, _ screenClass: String?) throws(FirebaseAnalyticsError)
        -> [String: Any]
    {
        try checkText("screen_name", name)
        var parameters: [String: Any] = ["screen_name": name]
        if let screenClass {
            try checkText("screen_class", screenClass)
            parameters["screen_class"] = screenClass
        }
        return parameters
    }

    /// Default parameters, where a `null` value clears the one of that name.
    static func defaults(_ params: [String: Json]) throws(FirebaseAnalyticsError) -> [String: Any] {
        var parameters: [String: Any] = [:]
        for (key, value) in params {
            try checkName(key, "parameter name", limit: nameLimit)
            parameters[key] = try scalar(key, value) ?? NSNull()
        }
        try checkCount(params.values.filter { $0 != .null }.count, "The default parameters")
        return parameters
    }

    static func sessionTimeout(_ timeoutMs: Double) throws(FirebaseAnalyticsError) {
        if !timeoutMs.isFinite || timeoutMs <= 0 {
            throw .invalidInput(
                message:
                    "The session timeout must be a positive number of milliseconds, not \(timeoutMs)."
            )
        }
    }

    static func userID(_ id: String?) throws(FirebaseAnalyticsError) {
        guard let id else { return }
        if id.isEmpty {
            throw .invalidInput(message: "The user ID is empty; pass null to remove it.")
        }
        if id.unicodeScalars.count > userIDLimit {
            throw .invalidInput(message: "The user ID is longer than \(userIDLimit) characters.")
        }
    }

    static func userProperties(_ properties: [String: String?]) throws(FirebaseAnalyticsError) {
        for (name, value) in properties {
            try checkName(name, "user property name", limit: userPropertyNameLimit)
            if reservedUserProperties.contains(name) {
                throw .invalidInput(message: "`\(name)` is a user property Analytics reserves.")
            }
            if let value, value.unicodeScalars.count > userPropertyValueLimit {
                throw .invalidInput(
                    message: "The value of the user property `\(name)` is longer than "
                        + "\(userPropertyValueLimit) characters.")
            }
        }
    }

    private static func itemList(_ list: [Json]) throws(FirebaseAnalyticsError) -> [[String: Any]] {
        if list.count > itemLimit {
            throw .invalidInput(
                message: "`items` holds \(list.count) items; Analytics takes up to \(itemLimit).")
        }
        var items: [[String: Any]] = []
        for item in list {
            guard case .object(let entries) = item else {
                throw .invalidInput(message: "Each of `items` is an object of text and numbers.")
            }
            var parameters: [String: Any] = [:]
            for (key, value) in entries {
                try checkName(key, "item parameter name", limit: nameLimit)
                parameters[key] = try scalar(key, value)
            }
            items.append(parameters)
        }
        return items
    }

    /// Text or a number, or `nil` for `null`. A whole number is an `Int64`, so Analytics
    /// counts it as an integer.
    private static func scalar(_ key: String, _ value: Json) throws(FirebaseAnalyticsError) -> Any?
    {
        switch value {
        case .null:
            return nil
        case .bool(let flag):
            return Int64(flag ? 1 : 0)
        case .number(let number):
            if let whole = Int64(exactly: number) { return whole }
            return number
        case .string(let text):
            try checkText(key, text)
            return text
        case .array, .object:
            throw .invalidInput(
                message: "The parameter `\(key)` is a list or an object; Analytics takes text and "
                    + "numbers, and a list only under `items`.")
        }
    }

    private static func checkName(_ name: String, _ kind: String, limit: Int)
        throws(FirebaseAnalyticsError)
    {
        guard let first = name.utf8.first else {
            throw .invalidInput(message: "The \(kind) is empty.")
        }
        guard isLetter(first), name.utf8.allSatisfy({ isLetter($0) || isDigit($0) || $0 == 0x5F })
        else {
            throw .invalidInput(
                message: "The \(kind) `\(name)` must start with a letter and hold only letters, "
                    + "digits, and underscores.")
        }
        if name.utf8.count > limit {
            throw .invalidInput(
                message: "The \(kind) `\(name)` is longer than \(limit) characters.")
        }
        if let prefix = reservedPrefixes.first(where: { name.hasPrefix($0) }) {
            throw .invalidInput(
                message: "The \(kind) `\(name)` starts with `\(prefix)`, which Analytics reserves.")
        }
    }

    /// Counts characters as Analytics does: Unicode code points.
    private static func checkText(_ key: String, _ text: String) throws(FirebaseAnalyticsError) {
        if text.unicodeScalars.count > textLimit {
            throw .invalidInput(
                message: "The value of `\(key)` is longer than \(textLimit) characters.")
        }
    }

    private static func checkCount(_ count: Int, _ what: String) throws(FirebaseAnalyticsError) {
        if count > parameterLimit {
            throw .invalidInput(
                message: "\(what) can have up to \(parameterLimit) parameters, not \(count).")
        }
    }

    private static func isLetter(_ byte: UInt8) -> Bool {
        (0x41...0x5A).contains(byte) || (0x61...0x7A).contains(byte)
    }

    private static func isDigit(_ byte: UInt8) -> Bool { (0x30...0x39).contains(byte) }
}
