import CryptoKit
import Foundation

/// A sound of the app, put where the system plays it from while the app is
/// closed.
enum AlarmSound {
    private static let prefix = "crosstive-alarm-"

    /// The name of the copy, or `nil` without a sound.
    static func file(_ uri: String?) async throws(AlarmsError) -> String? {
        guard let uri else { return nil }
        guard let url = URL(string: uri) else { throw .soundUnreadable }
        do {
            // Also `http`, where a development build has its files.
            let (sound, response) = try await URLSession.shared.data(from: url)
            guard (response as? HTTPURLResponse).map({ $0.statusCode == 200 }) ?? true,
                !sound.isEmpty
            else { throw AlarmsError.soundUnreadable }
            let folder = try folder()
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            // The content names the copy, so a sound that changed is another file.
            let hash = SHA256.hash(data: sound).prefix(8)
                .map { String(format: "%02x", $0) }.joined()
            let name = "\(prefix)\(hash).\(url.pathExtension.isEmpty ? "wav" : url.pathExtension)"
            let file = folder.appendingPathComponent(name)
            if !FileManager.default.fileExists(atPath: file.path) {
                // The alarm may ring after a restart, before the first unlock.
                try sound.write(to: file, options: [.atomic, .noFileProtection])
            }
            return name
        } catch {
            throw .soundUnreadable
        }
    }

    /// Deletes the copies that no alarm rings with. The app may keep sounds of its own there.
    static func deleteUnused(_ used: Set<String>) {
        guard let folder = try? folder() else { return }
        let names = (try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? []
        for name in names where name.hasPrefix(prefix) && !used.contains(name) {
            try? FileManager.default.removeItem(at: folder.appendingPathComponent(name))
        }
    }

    private static func folder() throws -> URL {
        try FileManager.default.url(
            for: .libraryDirectory, in: .userDomainMask, appropriateFor: nil, create: true
        ).appendingPathComponent("Sounds", isDirectory: true)
    }
}
