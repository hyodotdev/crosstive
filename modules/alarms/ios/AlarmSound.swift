import CryptoKit
import Foundation

/// A sound of the app, put where the system plays it from while the app is
/// closed.
enum AlarmSound {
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
            let folder = try FileManager.default.url(
                for: .libraryDirectory, in: .userDomainMask, appropriateFor: nil, create: true
            ).appendingPathComponent("Sounds", isDirectory: true)
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            // The content names the copy, so a sound that changed is another file.
            let hash = SHA256.hash(data: sound).prefix(8)
                .map { String(format: "%02x", $0) }.joined()
            let name = "alarm-\(hash).\(url.pathExtension.isEmpty ? "wav" : url.pathExtension)"
            let file = folder.appendingPathComponent(name)
            if !FileManager.default.fileExists(atPath: file.path) { try sound.write(to: file) }
            return name
        } catch {
            throw .soundUnreadable
        }
    }
}
