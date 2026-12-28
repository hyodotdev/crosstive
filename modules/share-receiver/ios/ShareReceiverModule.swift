import CrosstiveRuntime
import UIKit
import notify

/// The Swift implementation of the ShareReceiver module. The share extension
/// leaves each share in the app group; this moves it into the app.
final class ShareReceiverModule: ShareReceiverSpec, @unchecked Sendable {
    /// Keeps the share that started the app until JavaScript listens.
    private let shares = Broadcast<ReceivedShare>(waits: true)
    private let queue = DispatchQueue(label: "crosstive.share-receiver")
    private var observer: (any NSObjectProtocol)?

    init() {
        observer = NotificationCenter.default.addObserver(
            forName: UIApplication.didBecomeActiveNotification, object: nil, queue: nil
        ) { [weak self] _ in self?.look() }
        // Beside the other app on an iPad the app is active already.
        if let name = StoredShare.notification {
            var token = NOTIFY_TOKEN_INVALID
            notify_register_dispatch(name, &token, queue) { [weak self] _ in self?.look() }
        }
        look()
    }

    func received() -> AsyncStream<ReceivedShare> { shares.stream() }

    private func look() {
        queue.async { [shares] in Inbox.takeAll().forEach(shares.send) }
    }
}

private enum Inbox {
    /// Moves every finished share into the app, oldest first.
    static func takeAll() -> [ReceivedShare] {
        let files = FileManager.default
        guard let directory = StoredShare.directory() else { return [] }
        let folders =
            (try? files.contentsOfDirectory(
                at: directory, includingPropertiesForKeys: [.creationDateKey])) ?? []
        let cache = cacheDirectory()
        deleteOld(in: cache)
        return folders.sorted { created($0) < created($1) }.compactMap { folder in
            let record = folder.appendingPathComponent(StoredShare.record)
            // Without a record the extension still copies, or was ended before it was done.
            guard let data = try? Data(contentsOf: record),
                let share = try? JSONDecoder().decode(StoredShare.self, from: data)
            else {
                // Before the first unlock after a restart a record is there, but cannot be read.
                if created(folder) < dayAgo(),
                    (try? Data(contentsOf: record)) != nil
                        || !files.fileExists(atPath: record.path)
                {
                    try? files.removeItem(at: folder)
                }
                return nil
            }
            let own = cache.appendingPathComponent(folder.lastPathComponent, isDirectory: true)
            do {
                try files.createDirectory(at: cache, withIntermediateDirectories: true)
                try files.moveItem(at: folder, to: own)
            } catch {
                return nil
            }
            // The app has a day from now on, however long the share waited.
            try? files.setAttributes([.creationDate: Date()], ofItemAtPath: own.path)
            return received(share, in: own)
        }
    }

    private static func received(_ share: StoredShare, in folder: URL) -> ReceivedShare {
        let files = share.files.map { file in
            let url = folder.appendingPathComponent(file.path)
            let size = (try? url.resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? 0
            return ReceivedFile(
                uri: url.absoluteString, name: file.name, mimeType: file.mimeType,
                size: Double(size))
        }
        let words = SharedWords(url: share.url, text: share.text)
        return ReceivedShare(
            url: words.url, text: words.text, title: share.title, files: files,
            unreadableFiles: UInt32(share.unreadableFiles))
    }

    private static func cacheDirectory() -> URL {
        let caches = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        return caches.appendingPathComponent("crosstive-shares", isDirectory: true)
    }

    private static func deleteOld(in cache: URL) {
        let files = FileManager.default
        let folders =
            (try? files.contentsOfDirectory(
                at: cache, includingPropertiesForKeys: [.creationDateKey])) ?? []
        for folder in folders where created(folder) < dayAgo() {
            try? files.removeItem(at: folder)
        }
    }

    private static func dayAgo() -> Date { Date(timeIntervalSinceNow: -24 * 60 * 60) }

    private static func created(_ folder: URL) -> Date {
        (try? folder.resourceValues(forKeys: [.creationDateKey]))?.creationDate ?? .distantPast
    }
}

/// A link and a text, told apart the same way as on Android.
private struct SharedWords {
    var url: String?
    var text: String?

    init(url: String?, text: String?) {
        let text = text?.trimmingCharacters(in: .whitespacesAndNewlines)
        let link = text.flatMap { text in
            text.range(of: #"https?://\S+"#, options: .regularExpression).map { String(text[$0]) }
        }
        // Alone, a link is as the other app wrote it.
        self.url = url ?? link.map { $0 == text ? $0 : Self.withoutMarks($0) }
        self.text = text == self.url || text?.isEmpty == true ? nil : text
    }

    private static let marks: Set<Character> = Set(".,;:!?'\"…。、，．！？；：’”")
    private static let brackets: [Character: Character] = [
        ")": "(", "]": "[", "}": "{", ">": "<", "）": "（", "」": "「", "』": "『", "】": "【",
        "》": "《", "〉": "〈", "»": "«",
    ]

    /// The link without the marks of the sentence around it. A bracket that opens in the link stays.
    private static func withoutMarks(_ link: String) -> String {
        var url = link
        while let last = url.last {
            if let opening = brackets[last] {
                if url.filter({ $0 == opening }).count >= url.filter({ $0 == last }).count { break }
            } else if !marks.contains(last) {
                break
            }
            url.removeLast()
        }
        return url
    }
}
