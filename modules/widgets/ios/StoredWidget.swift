import Foundation

/// What the app hands to the extension that draws its widgets. Compiled into both.
struct StoredWidget: Codable {
    struct Face: Codable {
        var sizes: [String]?
        var from: Date?
        var rows: [Row]
        var background: String?
        var backgroundDark: String?
        /// Name of a file in `pictures()`.
        var picture: String?
        var url: String?
    }

    struct Row: Codable {
        var items: [Item]
        var align: String?
        var fill: Bool?
    }

    struct Item: Codable {
        var text: String?
        var symbol: String?
        /// Name of a file in `pictures()`.
        var picture: String?
        var until: Date?
        var since: Date?
        var progress: Double?
        var ring: Bool?
        var size: Double?
        var weight: String?
        var color: String?
        var colorDark: String?
        var lines: Int?
        var url: String?
    }

    var faces: [Face]

    /// The face for a size at a time: the latest that names the size, or else
    /// the latest that names none. Of two for the same time the later in the list counts.
    func face(for size: String, at date: Date) -> Face? {
        let come = faces.filter { ($0.from ?? .distantPast) <= date }
        let own = come.filter { $0.sizes?.contains(size) == true }
        return (own.isEmpty ? come.filter { $0.sizes == nil } : own)
            .reversed().max { ($0.from ?? .distantPast) < ($1.from ?? .distantPast) }
    }

    /// Holds the widgets, or `nil` when the app is not signed for its app group.
    static func directory() -> URL? {
        guard let group = Bundle.main.object(forInfoDictionaryKey: "CrosstiveAppGroup") as? String
        else { return nil }
        return FileManager.default
            .containerURL(forSecurityApplicationGroupIdentifier: group)?
            .appendingPathComponent("widgets", isDirectory: true)
    }

    static func pictures() -> URL? {
        directory()?.appendingPathComponent("pictures", isDirectory: true)
    }

    static func file(of widget: String) -> URL? {
        directory()?.appendingPathComponent("\(widget).json")
    }

    static func load(_ widget: String) -> StoredWidget? {
        guard let file = file(of: widget), let data = try? Data(contentsOf: file) else {
            return nil
        }
        return try? JSONDecoder().decode(StoredWidget.self, from: data)
    }
}
