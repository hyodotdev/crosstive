import CrosstiveRuntime
import Foundation
import UIKit
import UniformTypeIdentifiers

/// The Swift implementation of the Transfer module.
final class TransferModule: TransferSpec {
    private let lock = NSLock()
    private var running: [String: Exchange] = [:]
    private let events = Broadcast<TransferProgress>()
    private let background = BackgroundTime()

    init() { Parts.clear() }

    func download(
        id: String, url: String, to: String, options: DownloadOptions
    ) async throws(TransferError) -> Downloaded {
        let request = try Self.request(url, method: "GET", headers: options.headers)
        guard let file = URL(string: to), file.isFileURL else {
            throw .fileUnwritable(message: "\(to) is not a file:// URI.")
        }
        var kept: Kept?
        if options.resume == true, let url = request.url {
            guard request.value(forHTTPHeaderField: "Range") == nil else {
                throw .invalidInput(message: "`resume` sets the `Range` header itself.")
            }
            kept = Kept(of: url, for: file)
        }
        let download = Download(to: file, kept: kept)
        let response = try await transfer(
            id, download, request, timeoutMs: options.timeoutMs, kept: kept)
        return Downloaded(
            uri: to,
            size: Double(download.size),
            status: UInt32(response.statusCode),
            headers: Self.headers(of: response)
        )
    }

    func upload(
        id: String, uri: String, url: String, options: UploadOptions
    ) async throws(TransferError) -> UploadAnswer {
        let method =
            switch options.method ?? .post {
            case .post: "POST"
            case .put: "PUT"
            case .patch: "PATCH"
            }
        var request = try Self.request(url, method: method, headers: options.headers)
        if options.fields != nil && options.field == nil {
            throw .invalidInput(message: "`fields` needs `field`, the name of the file's field.")
        }
        if let type = options.mimeType, !Self.isHeaderValue(type) {
            throw .invalidInput(message: "`mimeType` holds a character a header cannot.")
        }
        guard let file = URL(string: uri), file.isFileURL else { throw .fileUnreadable }
        let type = options.mimeType ?? Self.mimeType(of: file)
        var form: Form?
        if let field = options.field {
            let made = Form(
                fields: options.fields ?? [:],
                field: field,
                fileName: options.fileName ?? file.lastPathComponent,
                mimeType: type
            )
            request.setValue(made.contentType, forHTTPHeaderField: "Content-Type")
            form = made
        } else if request.value(forHTTPHeaderField: "Content-Type") == nil {
            request.setValue(type, forHTTPHeaderField: "Content-Type")
        }
        let upload = Upload(of: file, form: form)
        let response = try await transfer(id, upload, request, timeoutMs: options.timeoutMs)
        return UploadAnswer(
            status: UInt32(response.statusCode),
            headers: Self.headers(of: response),
            body: upload.answer(encoding: response.textEncodingName)
        )
    }

    func cancel(id: String) async {
        // Gone at once, so the app can use the ID and a kept part again right away.
        if let transfer = lock.withLock({ running[id] }) {
            transfer.cancel()
            remove(id, transfer)
        }
        await events.delivered()
    }

    func progressed() -> AsyncStream<TransferProgress> {
        events.stream()
    }

    // No one is left to use what the running transfers bring.
    func javaScriptStopped() {
        let transfers = lock.withLock {
            defer { running.removeAll() }
            return Array(running.values)
        }
        for transfer in transfers {
            transfer.cancel()
        }
    }

    /// Runs `work` as the transfer `id`. JavaScript has all its progress when this returns.
    private func transfer(
        _ id: String, _ work: Work, _ request: URLRequest, timeoutMs: UInt32?, kept: Kept? = nil
    ) async throws(TransferError) -> HTTPURLResponse {
        let exchange = try begin(id, timeoutMs: timeoutMs, kept: kept)
        let outcome = await exchange.run(work, request: request)
        await events.delivered()
        end(id, exchange)
        return try outcome.get()
    }

    private func begin(
        _ id: String, timeoutMs: UInt32?, kept: Kept?
    ) throws(TransferError) -> Exchange {
        let transfer = Exchange(timeoutMs: timeoutMs ?? 60_000, kept: kept) {
            [events] bytes, total in
            events.send(
                TransferProgress(id: id, bytes: Double(bytes), total: total.map(Double.init)))
        }
        let isFree = lock.withLock {
            let isKeptUsed = kept != nil && running.values.contains { $0.kept == kept }
            guard running[id] == nil, !isKeptUsed else { return false }
            running[id] = transfer
            return true
        }
        guard isFree else { throw .busy }
        background.begin()
        return transfer
    }

    private func end(_ id: String, _ transfer: Exchange) {
        background.end()
        remove(id, transfer)
    }

    private func remove(_ id: String, _ transfer: Exchange) {
        lock.withLock {
            // After `cancel` the ID may belong to another transfer.
            if running[id] === transfer { running[id] = nil }
        }
    }

    private static func request(
        _ text: String, method: String, headers: [String: String]?
    ) throws(TransferError) -> URLRequest {
        guard let url = url(text), ["http", "https"].contains(url.scheme?.lowercased()),
            url.host?.isEmpty == false
        else { throw .invalidInput(message: "\"\(text)\" is not an http:// or https:// URL.") }
        var request = URLRequest(url: url)
        request.httpMethod = method
        for (name, value) in headers ?? [:] {
            let token = #"^[!#$%&'*+.^_`|~0-9A-Za-z-]+\z"#
            guard name.range(of: token, options: .regularExpression) != nil else {
                throw .invalidInput(message: "\"\(name)\" is not the name of a header.")
            }
            guard isHeaderValue(value) else {
                throw .invalidInput(message: "The header \(name) holds a character it cannot.")
            }
            request.setValue(value, forHTTPHeaderField: name)
        }
        return request
    }

    /// Takes a space or a letter such as `é` in a URL, as iOS 17 and newer do.
    private static func url(_ text: String) -> URL? {
        let allowed = CharacterSet(charactersIn: "!\"#$%&'()*+,-./:;=?@[]_~").union(.alphanumerics)
            .intersection(CharacterSet(charactersIn: "\u{21}"..."\u{7e}"))
        return URL(string: text)
            ?? text.addingPercentEncoding(withAllowedCharacters: allowed).flatMap(URL.init(string:))
    }

    private static func isHeaderValue(_ value: String) -> Bool {
        value.unicodeScalars.allSatisfy { $0 == "\t" || ("\u{20}"..."\u{7e}").contains($0) }
    }

    private static func headers(of response: HTTPURLResponse) -> [String: String] {
        var headers: [String: String] = [:]
        for (name, value) in response.allHeaderFields {
            headers["\(name)".lowercased()] = "\(value)"
        }
        return headers
    }

    private static func mimeType(of file: URL) -> String {
        UTType(filenameExtension: file.pathExtension)?.preferredMIMEType
            ?? "application/octet-stream"
    }
}

/// Asks iOS for time to finish, about 30 seconds, each time the app leaves the
/// screen while transfers run.
private final class BackgroundTime: @unchecked Sendable {
    private let lock = NSLock()
    private var count = 0
    /// Keeps the time until it is signaled. `nil` while the app has none.
    private var gate: DispatchSemaphore?

    init() {
        // The time iOS took back in the background is there again for the next visit.
        NotificationCenter.default.addObserver(
            forName: UIApplication.willEnterForegroundNotification, object: nil, queue: nil
        ) { [weak self] _ in self?.request() }
    }

    func begin() {
        lock.withLock { count += 1 }
        request()
    }

    func end() {
        lock.withLock {
            count -= 1
            if count == 0 { release() }
        }
    }

    private func request() {
        let gate = DispatchSemaphore(value: 0)
        let isNeeded = lock.withLock {
            guard count > 0, self.gate == nil else { return false }
            self.gate = gate
            return true
        }
        guard isNeeded else { return }
        // iOS gives the time until the block returns, and calls it again with
        // `true` when the time is over, or only so when it gives none.
        ProcessInfo.processInfo.performExpiringActivity(withReason: "Transfer") {
            [weak self] isOver in
            if !isOver { return gate.wait() }
            gate.signal()
            self?.lock.withLock {
                if self?.gate === gate { self?.gate = nil }
            }
        }
    }

    /// Call with the lock.
    private func release() {
        gate?.signal()
        gate = nil
    }
}
