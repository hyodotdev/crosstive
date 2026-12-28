import CryptoKit
import Foundation

/// Asks the host for updates and gets their files, one after another.
actor Updater {
    private let settings: UpdateSettings
    private let store: UpdateStore
    private let report: @Sendable (UpdateProgress) -> Void
    /// The download that runs, which a second call waits for.
    private var download: Task<Manifest?, Error>?

    init(
        settings: UpdateSettings, store: UpdateStore,
        report: @escaping @Sendable (UpdateProgress) -> Void
    ) {
        self.settings = settings
        self.store = store
        self.report = report
    }

    /// The newest update of the channel, when it should run.
    func newest() async throws -> Manifest? {
        // A debug build takes its JavaScript from Metro.
        guard store.canRun else { return nil }
        let channel = store.channel ?? settings.channel
        let address = settings.url.appendingPathComponent(channel)
            .appendingPathComponent("\(Self.platform)-\(settings.runtime).json")
        var request = URLRequest(url: address, cachePolicy: .reloadIgnoringLocalCacheData)
        request.timeoutInterval = 30
        let (data, response) = try await answer { try await URLSession.shared.data(for: request) }
        // Nothing was exported for this native code.
        if response == 404 { return nil }
        guard response == 200 else {
            throw UpdatesError.network(message: "The host answered \(response) for \(address).")
        }
        let update = try verified(data)
        guard update.platform == Self.platform, update.runtime == settings.runtime,
            update.channel == channel
        else {
            throw UpdatesError.untrusted(message: "\(address) holds an update for another app.")
        }
        return store.wants(update).isWanted ? update : nil
    }

    /// Gets the newest update and makes it the next to run.
    func downloadNewest() async throws -> (update: Manifest, isNew: Bool)? {
        if let download {
            return try await download.value.map { ($0, false) }
        }
        var isNew = false
        let task = Task<Manifest?, Error> {
            // Again when the app changes the channel meanwhile.
            while true {
                let turn = store.turn
                guard let update = try await newest() else {
                    if store.turn != turn { continue }
                    return nil
                }
                if store.wants(update).isDownloaded { return update }
                try await get(update)
                if try storing({ try store.accept(update, turn: turn) }) {
                    isNew = true
                    return update
                }
            }
        }
        download = task
        defer { download = nil }
        return try await task.value.map { ($0, isNew) }
    }

    /// Gets the files of `update` that the app lacks.
    private func get(_ update: Manifest) async throws {
        let place = store.partial(update)
        let missing = try update.files.filter { file in
            guard !file.path.hasPrefix("/"), !file.path.split(separator: "/").contains("..") else {
                throw UpdatesError.untrusted(message: "An update has a file at \(file.path).")
            }
            let target = place.appendingPathComponent(file.path)
            // From a download that was cut off.
            if Self.isIntact(target, file) { return false }
            return try !storing {
                try FileManager.default.createDirectory(
                    at: target.deletingLastPathComponent(), withIntermediateDirectories: true)
                try? FileManager.default.removeItem(at: target)
                guard let copy = store.copies(of: file).first(where: { Self.isIntact($0, file) })
                else { return false }
                try FileManager.default.copyItem(at: copy, to: target)
                return true
            }
        }
        // Equal files are on the host once.
        let wanted = Dictionary(grouping: missing, by: \.sha256)
        let total = wanted.values.reduce(0) { $0 + $1[0].size }
        let downloads = FileDownloads { [report] received in
            report(UpdateProgress(receivedBytes: Double(received), totalBytes: Double(total)))
        }
        defer { downloads.end() }
        for (sha256, files) in wanted {
            let address = settings.url.appendingPathComponent("files").appendingPathComponent(
                sha256)
            let (file, response) = try await answer {
                try await downloads.file(at: address, size: files[0].size)
            }
            defer { try? FileManager.default.removeItem(at: file) }
            guard response == 200 else {
                throw UpdatesError.network(message: "The host answered \(response) for \(address).")
            }
            guard Self.isIntact(file, files[0]) else {
                throw UpdatesError.untrusted(
                    message: "\(address) is not the file that was signed.")
            }
            try storing {
                for target in files {
                    try FileManager.default.copyItem(
                        at: file, to: place.appendingPathComponent(target.path))
                }
            }
        }
    }

    /// The update in the host's answer, when the app's key signed it.
    private func verified(_ data: Data) throws -> Manifest {
        struct Envelope: Decodable {
            let update: String
            let signature: String
        }
        guard let envelope = try? JSONDecoder().decode(Envelope.self, from: data),
            let signature = Data(base64Encoded: envelope.signature),
            let key = try? P256.Signing.PublicKey(derRepresentation: settings.publicKey),
            let signed = try? P256.Signing.ECDSASignature(derRepresentation: signature),
            key.isValidSignature(signed, for: Data(envelope.update.utf8)),
            let update = try? JSONDecoder().decode(Manifest.self, from: Data(envelope.update.utf8))
        else {
            throw UpdatesError.untrusted(
                message: "The host's update is not signed with the key of `updates.publicKey`.")
        }
        return update
    }

    private static func isIntact(_ url: URL, _ file: Manifest.File) -> Bool {
        guard let data = try? Data(contentsOf: url, options: .alwaysMapped),
            data.count == file.size
        else { return false }
        return SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined() == file.sha256
    }

    /// The status of the host's answer with what came with it.
    private func answer<Body>(
        _ ask: () async throws -> (Body, URLResponse)
    ) async throws -> (Body, Int) {
        do {
            let (body, response) = try await ask()
            return (body, (response as? HTTPURLResponse)?.statusCode ?? 200)
        } catch let error as URLError where error.code == .cannotWriteToFile {
            throw UpdatesError.failed(message: error.localizedDescription)
        } catch {
            throw UpdatesError.network(message: error.localizedDescription)
        }
    }

    private func storing<Value>(_ work: () throws -> Value) throws -> Value {
        do {
            return try work()
        } catch {
            throw UpdatesError.failed(message: error.localizedDescription)
        }
    }

    private static var platform: String {
        #if os(tvOS)
            "tvos"
        #else
            "ios"
        #endif
    }
}

/// Downloads files one after another and reports how much of all came.
private final class FileDownloads: NSObject, URLSessionDownloadDelegate, @unchecked Sendable {
    private let report: @Sendable (Int64) -> Void
    private var session: URLSession!
    // Used on the session's queue only, apart from between two files.
    private var continuation: CheckedContinuation<(URL, URLResponse), Error>?
    private var file: Result<URL, Error>?
    private var before: Int64 = 0
    /// The size of the file that comes, which a host that compresses sends in fewer bytes.
    private var size: Int64 = 0
    private var reported = Date.distantPast

    init(report: @escaping @Sendable (Int64) -> Void) {
        self.report = report
        super.init()
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = 60
        session = URLSession(configuration: configuration, delegate: self, delegateQueue: nil)
    }

    func file(at url: URL, size: Int64) async throws -> (URL, URLResponse) {
        try await withCheckedThrowingContinuation { continuation in
            session.delegateQueue.addOperation {
                self.continuation = continuation
                self.size = size
                self.session.downloadTask(with: url).resume()
            }
        }
    }

    func end() { session.finishTasksAndInvalidate() }

    func urlSession(
        _ session: URLSession, downloadTask: URLSessionDownloadTask, didWriteData bytes: Int64,
        totalBytesWritten: Int64, totalBytesExpectedToWrite: Int64
    ) {
        guard -reported.timeIntervalSinceNow >= 0.1 else { return }
        reported = Date()
        report(before + min(totalBytesWritten, size))
    }

    func urlSession(
        _ session: URLSession, downloadTask: URLSessionDownloadTask,
        didFinishDownloadingTo location: URL
    ) {
        // iOS deletes its file when this returns.
        let own = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        file = Result {
            try FileManager.default.moveItem(at: location, to: own)
            return own
        }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?)
    {
        let result = file
        file = nil
        before += size
        if error == nil, result != nil { report(before) }
        guard let continuation else { return }
        self.continuation = nil
        do {
            if let error { throw error }
            guard let result, let response = task.response else {
                throw URLError(.badServerResponse)
            }
            continuation.resume(returning: (try result.get(), response))
        } catch {
            continuation.resume(throwing: error)
        }
    }
}
