import Foundation
import ImageIO
import UniformTypeIdentifiers

/// The pictures of widgets, in the app group, because the extension that
/// draws them reads neither the app's files nor the network.
enum WidgetPictures {
    private static let timeout: TimeInterval = 10

    /// Saves a copy that is no larger than its place, and returns its name.
    /// The system refuses to draw much larger ones.
    static func store(
        _ uri: String, height: Double? = nil, largestSide: Double = 1092
    ) async throws(WidgetsError) -> String {
        guard let url = URL(string: uri), let directory = StoredWidget.pictures(),
            let source = CGImageSourceCreateWithData(try await read(url) as CFData, nil)
        else { throw .imageUnreadable }
        // A wide picture is wider than its height, up to the width of a widget.
        let side = height.map { min($0 * max(1, ratio(source)), largestSide) } ?? largestSide
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: side,
        ]
        let name = "\(UUID().uuidString).png"
        let file = directory.appendingPathComponent(name)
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
        return name
    }

    /// How many times wider than high a picture is.
    private static func ratio(_ source: CGImageSource) -> Double {
        let facts = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
        guard let width = facts?[kCGImagePropertyPixelWidth] as? Double,
            let height = facts?[kCGImagePropertyPixelHeight] as? Double, width > 0, height > 0
        else { return 1 }
        // From 5 on, a camera that was held upright keeps the picture on its side.
        let isTurned = (facts?[kCGImagePropertyOrientation] as? Int ?? 1) >= 5
        return isTurned ? height / width : width / height
    }

    private static func read(_ url: URL) async throws(WidgetsError) -> Data {
        do {
            guard url.scheme?.lowercased() == "https" else {
                guard url.isFileURL else { throw WidgetsError.imageUnreadable }
                return try Data(contentsOf: url)
            }
            let request = URLRequest(url: url, timeoutInterval: timeout)
            return try await URLSession.shared.data(for: request).0
        } catch {
            throw .imageUnreadable
        }
    }

    /// Deletes what no widget shows. One that was just saved may belong to a
    /// `show` that still runs.
    static func deleteUnused(widgets: Set<String>) {
        let files = FileManager.default
        guard let directory = StoredWidget.pictures() else { return }
        let shown = widgets.filter {
            StoredWidget.file(of: $0).map { files.fileExists(atPath: $0.path) } == true
        }
        let read = shown.compactMap(StoredWidget.load)
        // Before the first unlock after a restart none can be read.
        guard read.count == shown.count else { return }
        let faces = read.flatMap(\.faces)
        let items = faces.flatMap(\.rows).flatMap(\.items)
        let used = Set(faces.compactMap(\.picture) + items.compactMap(\.picture))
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
