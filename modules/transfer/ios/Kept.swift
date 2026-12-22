import CryptoKit
import Foundation

/// What arrived of one URL for one file. It stays in the caches until a
/// download with `resume` has the whole file.
struct Kept: Equatable {
    let part: URL

    init(of url: URL, for destination: URL) {
        // iOS moves the app's home directory with an update.
        let home = NSHomeDirectory()
        let path = destination.path
        let place = path.hasPrefix(home) ? String(path.dropFirst(home.count)) : path
        let hash = SHA256.hash(data: Data("\(url.absoluteString)\n\(place)".utf8))
        part = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("crosstive-transfer", isDirectory: true)
            .appendingPathComponent(hash.map { String(format: "%02x", $0) }.joined())
    }

    /// Holds the header that tells whether the server still has the same file.
    private var version: URL { part.appendingPathExtension("version") }

    /// The size and the version of what is there, or `nil` when nothing can go on.
    func state() -> (size: Int64, version: String)? {
        guard let size = try? FileManager.default.attributesOfItem(atPath: part.path)[.size],
            let size = size as? Int64, size > 0,
            let version = try? String(contentsOf: version, encoding: .utf8), !version.isEmpty
        else { return nil }
        return (size, version)
    }

    /// Makes an empty part for a new file.
    func begin(_ version: String) throws {
        remove()
        try FileManager.default.createDirectory(
            at: part.deletingLastPathComponent(), withIntermediateDirectories: true)
        // The part last, so it never goes with the version of another file.
        try Data(version.utf8).write(to: self.version)
        try Data().write(to: part)
    }

    func remove() {
        try? FileManager.default.removeItem(at: part)
        try? FileManager.default.removeItem(at: version)
    }

    /// The `ETag` of an answer, or else its date. `nil` when neither can tell files apart.
    static func version(of response: HTTPURLResponse) -> String? {
        if let tag = response.value(forHTTPHeaderField: "ETag"), tag.hasPrefix("\"") { return tag }
        return response.value(forHTTPHeaderField: "Last-Modified")
    }

    /// Whether `response` is the rest of the part, from `size` to the end. Returns the whole size.
    static func total(
        of response: HTTPURLResponse, from size: Int64, version: String
    ) -> Int64? {
        let name = version.hasPrefix("\"") ? "ETag" : "Last-Modified"
        guard response.statusCode == 206, !response.isEncoded,
            [nil, version].contains(response.value(forHTTPHeaderField: name)),
            let range = response.value(forHTTPHeaderField: "Content-Range"),
            let total = range.split(separator: "/").last.flatMap({ Int64($0) }),
            range == "bytes \(size)-\(total - 1)/\(total)"
        else { return nil }
        return total
    }
}

extension HTTPURLResponse {
    /// Whether the body is compressed, so its length is not the length of the file.
    var isEncoded: Bool {
        (value(forHTTPHeaderField: "Content-Encoding") ?? "identity").lowercased() != "identity"
    }
}
