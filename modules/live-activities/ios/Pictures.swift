import Foundation
import ImageIO
import UniformTypeIdentifiers

/// The pictures of live activities, in the app group, because the extension
/// that draws them reads neither the app's files nor the network.
@available(iOS 16.2, *)
enum Pictures {
    /// A larger one than its place on the screen may keep the live activity from showing.
    private static let largestSide = 120
    private static let timeout: TimeInterval = 10

    /// Saves a small copy of the picture and returns its name.
    static func store(_ uri: String) async throws(LiveActivitiesError) -> String {
        guard let url = URL(string: uri), let directory = CrosstiveActivity.directory(),
            let source = CGImageSourceCreateWithData(try await read(url) as CFData, nil)
        else { throw .imageUnreadable }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: largestSide,
        ]
        let name = "\(UUID().uuidString).png"
        let file = directory.appendingPathComponent(name)
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
            let output = CGImageDestinationCreateWithURL(
                file as CFURL, UTType.png.identifier as CFString, 1, nil)
        else { throw .imageUnreadable }
        CGImageDestinationAddImage(output, image, nil)
        guard CGImageDestinationFinalize(output) else { throw .imageUnreadable }
        // The Lock Screen draws while the device is locked.
        try? FileManager.default.setAttributes(
            [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication],
            ofItemAtPath: file.path)
        deleteUnused()
        return name
    }

    private static func read(_ url: URL) async throws(LiveActivitiesError) -> Data {
        do {
            guard url.scheme?.lowercased() == "https" else {
                guard url.isFileURL else { throw LiveActivitiesError.imageUnreadable }
                return try Data(contentsOf: url)
            }
            let request = URLRequest(url: url, timeoutInterval: timeout)
            return try await URLSession.shared.data(for: request).0
        } catch {
            throw .imageUnreadable
        }
    }

    /// Deletes what no live activity shows. One that was just saved may still be on its way.
    static func deleteUnused() {
        let files = FileManager.default
        guard let directory = CrosstiveActivity.directory() else { return }
        let used = Set(Activities.Live.activities.compactMap(\.content.state.image))
        let saved =
            (try? files.contentsOfDirectory(
                at: directory, includingPropertiesForKeys: [.creationDateKey])) ?? []
        for file in saved where !used.contains(file.lastPathComponent) {
            let created = try? file.resourceValues(forKeys: [.creationDateKey]).creationDate
            if (created ?? .distantPast).timeIntervalSinceNow < -60 {
                try? files.removeItem(at: file)
            }
        }
    }
}
