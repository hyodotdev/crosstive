import CoreNFC
import CrosstiveRuntime

/// The Swift implementation of the Nfc module.
final class NfcModule: NfcSpec, @unchecked Sendable {
    /// One reader at a time, as the system has it.
    private let lock = NSLock()
    private var reader: Reader?

    init() {}

    func state() async -> NfcState { NFCTagReaderSession.readingAvailable ? .on : .unavailable }

    func read(options: NfcOptions?) async throws(NfcError) -> NfcTag? {
        let reader = try begin(options?.messageIOS)
        return try await finish(reader, options?.doneMessageIOS) { () async throws(NfcError) in
            try await reader.tag()
        }
    }

    func write(records: [NewRecord], options: WriteOptions?) async throws(NfcError) -> NfcTag? {
        guard !records.isEmpty else { throw .invalidInput(message: "There is no record to write.") }
        let message = NFCNDEFMessage(records: try records.map(payload))
        let reader = try begin(options?.messageIOS)
        return try await finish(reader, options?.doneMessageIOS) { () async throws(NfcError) in
            guard let tag = try await reader.tag() else { return nil }
            let written = try await reader.write(message, on: tag, locks: options?.locks == true)
            return written ? tag : nil
        }
    }

    func open(options: NfcOptions?) async throws(NfcError) -> NfcTag? {
        let reader = try begin(options?.messageIOS)
        do {
            let tag = try await reader.tag()
            if tag != nil, let message = options?.doneMessageIOS { reader.show(message) }
            return tag
        } catch {
            end(reader, error.message, failed: true)
            throw error
        }
    }

    func send(command: Data) async throws(NfcError) -> Data {
        guard let reader = lock.withLock({ reader }) else { throw .notOpen }
        return try await reader.send(command)
    }

    func close(options: CloseOptions?) async {
        guard let reader = lock.withLock({ reader }) else { return }
        end(reader, options?.messageIOS, failed: options?.failedIOS == true)
    }

    func javaScriptStopped() {
        if let reader = lock.withLock({ reader }) { end(reader, nil, failed: false) }
    }

    private func begin(_ message: String?) throws(NfcError) -> Reader {
        guard NFCTagReaderSession.readingAvailable else { throw .unavailable }
        lock.lock()
        defer { lock.unlock() }
        guard reader == nil else { throw .busy }
        let new = try Reader(message ?? "Hold your iPhone near the tag.") { [weak self] in
            self?.forget($0)
        }
        reader = new
        return new
    }

    private func forget(_ old: Reader) {
        lock.withLock { if reader === old { reader = nil } }
    }

    private func end(_ reader: Reader, _ message: String?, failed: Bool) {
        forget(reader)
        reader.close(message, failed: failed)
    }

    /// Does the work of one call and closes the sheet after it.
    private func finish(
        _ reader: Reader, _ message: String?, _ work: () async throws(NfcError) -> NfcTag?
    ) async throws(NfcError) -> NfcTag? {
        do {
            let tag = try await work()
            end(reader, message, failed: false)
            return tag
        } catch {
            end(reader, error.message, failed: true)
            throw error
        }
    }
}

extension NfcError {
    /// What the sheet tells as it closes.
    fileprivate var message: String {
        switch self {
        case .readOnly: "This tag cannot be changed."
        case .tooLarge: "This tag is too small."
        case .tagLost: "The tag was taken away too early."
        default: "The tag could not be read."
        }
    }
}

private func payload(_ record: NewRecord) throws(NfcError) -> NFCNDEFPayload {
    if let text = record.text {
        let language = Locale(identifier: record.language ?? "en")
        if let payload = NFCNDEFPayload.wellKnownTypeTextPayload(string: text, locale: language) {
            return payload
        }
    } else if let url = record.url {
        if let payload = NFCNDEFPayload.wellKnownTypeURIPayload(string: url) { return payload }
        throw .invalidInput(message: "`\(url)` is not a URL.")
    } else if let kind = record.kind {
        // `image/png`, or `example.com:order` for an external type.
        guard kind.range(of: #"^[^/:]+[/:].+\z"#, options: .regularExpression) != nil else {
            throw .invalidInput(message: "`\(kind)` is not a kind.")
        }
        return NFCNDEFPayload(
            format: kind.contains("/") ? .media : .nfcExternal, type: Data(kind.utf8),
            identifier: Data(), payload: record.data ?? Data())
    }
    throw .invalidInput(message: "A record needs a text, a url, or a kind.")
}
