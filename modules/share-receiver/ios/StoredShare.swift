import Foundation

/// A share on its way from the extension to the app, which run apart. Each has
/// a folder in the app group with its files and, written last, this record.
struct StoredShare: Codable {
    struct File: Codable {
        /// Where it is, from the folder of the share.
        var path: String
        var name: String
        var mimeType: String?
    }

    var url: String?
    var text: String?
    var title: String?
    var files: [File] = []
    var unreadableFiles = 0

    var isEmpty: Bool { url == nil && text == nil && files.isEmpty && unreadableFiles == 0 }

    static let record = "share.json"

    private static var group: String? {
        Bundle.main.object(forInfoDictionaryKey: "CrosstiveAppGroup") as? String
    }

    /// What the extension tells the app through the system when a share is there.
    static var notification: String? { group.map { "\($0).crosstive.share" } }

    /// Holds a folder for each share, or `nil` when the app is not signed for its app group.
    static func directory() -> URL? {
        guard let group else { return nil }
        return FileManager.default
            .containerURL(forSecurityApplicationGroupIdentifier: group)?
            .appendingPathComponent("shares", isDirectory: true)
    }
}
