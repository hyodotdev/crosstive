import ActivityKit
import Foundation

/// What the app hands to the extension that draws a live activity, and what a
/// server sends in a push. Compiled into both.
@available(iOS 16.2, *)
struct CrosstiveActivity: ActivityAttributes {
    struct Button: Codable, Hashable {
        var title: String
        var url: String
    }

    /// The names are those of `LiveActivityContent` in JavaScript.
    struct ContentState: Codable, Hashable {
        var title: String
        var text: String?
        var shortText: String?
        var symbolIOS: String?
        /// Name of a file in `directory()`.
        var image: String?
        var progress: Double?
        var steps: Int?
        var startedAt: Double?
        var endsAt: Double?
        var color: String?
        var url: String?
        var buttons: [Button]?
    }

    var id: String

    /// Holds the pictures, or `nil` when the app is not signed for its app group.
    static func directory() -> URL? {
        guard let group = Bundle.main.object(forInfoDictionaryKey: "CrosstiveAppGroup") as? String
        else { return nil }
        return FileManager.default
            .containerURL(forSecurityApplicationGroupIdentifier: group)?
            .appendingPathComponent("live-activities", isDirectory: true)
    }
}

@available(iOS 16.2, *)
extension CrosstiveActivity.ContentState {
    /// The names before 0.3: an activity that ran while the app updated has them, and so may a push.
    private enum OldKeys: String, CodingKey { case symbol, startedAtMs, endsAtMs }

    init(from decoder: any Decoder) throws {
        let new = try decoder.container(keyedBy: CodingKeys.self)
        let old = try decoder.container(keyedBy: OldKeys.self)
        self.init(
            title: try new.decode(String.self, forKey: .title),
            text: try new.decodeIfPresent(String.self, forKey: .text),
            shortText: try new.decodeIfPresent(String.self, forKey: .shortText),
            symbolIOS: try new.decodeIfPresent(String.self, forKey: .symbolIOS)
                ?? old.decodeIfPresent(String.self, forKey: .symbol),
            image: try new.decodeIfPresent(String.self, forKey: .image),
            progress: try new.decodeIfPresent(Double.self, forKey: .progress),
            steps: try new.decodeIfPresent(Int.self, forKey: .steps),
            startedAt: try new.decodeIfPresent(Double.self, forKey: .startedAt)
                ?? old.decodeIfPresent(Double.self, forKey: .startedAtMs),
            endsAt: try new.decodeIfPresent(Double.self, forKey: .endsAt)
                ?? old.decodeIfPresent(Double.self, forKey: .endsAtMs),
            color: try new.decodeIfPresent(String.self, forKey: .color),
            url: try new.decodeIfPresent(String.self, forKey: .url),
            buttons: try new.decodeIfPresent([CrosstiveActivity.Button].self, forKey: .buttons)
        )
    }
}
