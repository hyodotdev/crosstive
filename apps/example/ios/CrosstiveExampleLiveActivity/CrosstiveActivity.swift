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
        var symbol: String?
        /// Name of a file in `directory()`.
        var image: String?
        var progress: Double?
        var steps: Int?
        var startedAtMs: Double?
        var endsAtMs: Double?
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
