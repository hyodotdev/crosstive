import CoreNFC
import CrosstiveRuntime

/// The system's sheet and the tag that was held to the phone while it showed.
final class Reader: NSObject, NFCTagReaderSessionDelegate, @unchecked Sendable {
    private let lock = NSLock()
    private var session: NFCTagReaderSession?
    private var waiting: CheckedContinuation<Result<NFCTag?, NfcError>, Never>?
    /// What came before anybody waited.
    private var result: Result<NFCTag?, NfcError>?
    private var tag: NFCTag?
    /// The user or the app closed the sheet.
    private var isClosed = false
    private let ended: @Sendable (Reader) -> Void

    init(_ message: String, ended: @escaping @Sendable (Reader) -> Void) throws(NfcError) {
        self.ended = ended
        super.init()
        // FeliCa needs a list of systems in Info.plist, without which the system refuses to start.
        let hasFelica =
            Bundle.main.object(
                forInfoDictionaryKey: "com.apple.developer.nfc.readersession.felica.systemcodes")
            != nil
        let kinds: NFCTagReaderSession.PollingOption =
            hasFelica ? [.iso14443, .iso15693, .iso18092] : [.iso14443, .iso15693]
        let session =
            if #available(iOS 26.4, *) {
                NFCTagReaderSession(configuration: .init(pollingOption: kinds), delegate: self)
            } else {
                NFCTagReaderSession(pollingOption: kinds, delegate: self)
            }
        guard let session else { throw .unavailable }
        self.session = session
        session.alertMessage = message
        session.begin()
    }

    func show(_ message: String) { lock.withLock { session }?.alertMessage = message }

    func close(_ message: String?, failed: Bool) {
        let session = lock.withLock {
            isClosed = true
            return self.session.take()
        }
        settle(.success(nil))
        guard let session else { return }
        if failed {
            session.invalidate(errorMessage: message ?? "")
        } else {
            if let message { session.alertMessage = message }
            session.invalidate()
        }
    }

    private func settle(_ new: Result<NFCTag?, NfcError>) {
        lock.withLock {
            guard let waiting else {
                if result == nil { result = new }
                return
            }
            self.waiting = nil
            waiting.resume(returning: new)
        }
    }

    // MARK: The session

    func tagReaderSessionDidBecomeActive(_ session: NFCTagReaderSession) {}

    func tagReaderSession(_ session: NFCTagReaderSession, didInvalidateWithError error: any Error) {
        let isCancelled =
            (error as? NFCReaderError)?.code == .readerSessionInvalidationErrorUserCanceled
        lock.withLock {
            self.session = nil
            if isCancelled { isClosed = true }
        }
        settle(isCancelled ? .success(nil) : .failure(NfcError(error)))
        ended(self)
    }

    func tagReaderSession(_ session: NFCTagReaderSession, didDetect tags: [NFCTag]) {
        guard let tag = tags.first else { return }
        settle(.success(tag))
    }

    // MARK: The tag

    /// Waits for a tag, connects to it, and reads it. `nil` when the user or the app closed the
    /// sheet.
    func tag() async throws(NfcError) -> NfcTag? {
        let tag = try await withCheckedContinuation { continuation in
            lock.withLock {
                if let result {
                    continuation.resume(returning: result)
                } else {
                    waiting = continuation
                }
            }
        }.get()
        guard let tag, let session = lock.withLock({ session }) else { return nil }
        guard let content = tag.content else { throw .unavailable }
        do {
            try await session.connect(to: tag)
            lock.withLock { self.tag = tag }
            let (status, capacity) = try await content.queryNDEFStatus()
            let records = status == .notSupported ? [] : try await content.records()
            return NfcTag(
                id: tag.number?.map { String(format: "%02x", $0) }.joined(),
                technologies: tag.technologies,
                records: records,
                writable: status == .readWrite,
                capacity: status == .notSupported ? nil : UInt32(capacity)
            )
        } catch {
            if wasClosed(error) { return nil }
            throw NfcError(error)
        }
    }

    /// Whether the call failed because the user or the app closed the sheet.
    private func wasClosed(_ error: any Error) -> Bool {
        (error as? NFCReaderError)?.code == .readerSessionInvalidationErrorUserCanceled
            || lock.withLock { isClosed }
    }

    /// `false` when the user or the app closed the sheet.
    func write(_ message: NFCNDEFMessage, on description: NfcTag, locks: Bool)
        async throws(NfcError) -> Bool
    {
        guard let content = lock.withLock({ tag })?.content else { throw .tagLost }
        guard description.writable else { throw .readOnly }
        guard message.length <= description.capacity ?? 0 else { throw .tooLarge }
        do {
            try await content.writeNDEF(message)
            if locks { try await content.writeLock() }
            return true
        } catch {
            if wasClosed(error) { return false }
            throw NfcError(error)
        }
    }

    func send(_ command: Data) async throws(NfcError) -> Data {
        guard let tag = lock.withLock({ tag }) else { throw .notOpen }
        do {
            switch tag {
            case .iso7816(let tag): return try await tag.answer(to: command)
            case .miFare(let tag) where tag.mifareFamily == .desfire:
                guard let apdu = NFCISO7816APDU(data: command) else { throw NfcError.badCommand }
                let (data, first, second) = try await tag.sendMiFareISO7816Command(apdu)
                return data + [first, second]
            case .miFare(let tag): return try await tag.sendMiFareCommand(commandPacket: command)
            case .feliCa(let tag): return try await tag.answer(to: command)
            case .iso15693(let tag):
                guard command.count >= 2 else { throw NfcError.badCommand }
                let bytes = [UInt8](command)
                let (flags, answer) = try await tag.sendRequest(
                    requestFlags: Int(bytes[0]), commandCode: Int(bytes[1]),
                    data: Data(bytes.dropFirst(2)))
                return Data([flags.rawValue]) + (answer ?? Data())
            @unknown default: throw NfcError.badCommand
            }
        } catch {
            if wasClosed(error) { throw .notOpen }
            throw NfcError(error)
        }
    }
}

extension Optional {
    fileprivate mutating func take() -> Wrapped? {
        defer { self = nil }
        return self
    }
}

extension NFCISO7816Tag {
    fileprivate func answer(to command: Data) async throws -> Data {
        guard let apdu = NFCISO7816APDU(data: command) else { throw NfcError.badCommand }
        let (data, first, second) = try await sendCommand(apdu: apdu)
        return data + [first, second]
    }
}

extension NFCFeliCaTag {
    /// The command and the answer start with their length, which iOS adds and may leave out.
    fileprivate func answer(to command: Data) async throws -> Data {
        let bytes = [UInt8](command)
        guard bytes.count >= 2, Int(bytes[0]) == bytes.count else { throw NfcError.badCommand }
        let answer = [UInt8](
            try await sendFeliCaCommand(commandPacket: Data(bytes.dropFirst())))
        // The code of an answer is one more than the command's.
        let hasLength =
            answer.count >= 2 && Int(answer[0]) == answer.count && answer[1] == bytes[1] &+ 1
        return Data(hasLength ? answer : [UInt8(clamping: answer.count + 1)] + answer)
    }
}

extension NFCTag {
    fileprivate var content: (any NFCNDEFTag)? {
        switch self {
        case .iso7816(let tag): tag
        case .miFare(let tag): tag
        case .feliCa(let tag): tag
        case .iso15693(let tag): tag
        @unknown default: nil
        }
    }

    fileprivate var number: Data? {
        switch self {
        case .iso7816(let tag): tag.identifier
        case .miFare(let tag): tag.identifier
        case .feliCa(let tag): tag.currentIDm
        case .iso15693(let tag): Data(tag.identifier.reversed())
        @unknown default: nil
        }
    }

    fileprivate var technologies: [NfcTechnology] {
        switch self {
        case .iso7816: [.iso7816]
        case .miFare(let tag):
            tag.mifareFamily == .desfire ? [.iso7816] : [.mifareUltralight]
        case .feliCa: [.felica]
        case .iso15693: [.iso15693]
        @unknown default: []
        }
    }
}

extension NFCNDEFTag {
    /// Reads what is on the tag. A tag that never held a record fails to read, and has none.
    fileprivate func records() async throws -> [NfcRecord] {
        do {
            return try await readNDEF().records.map(NfcRecord.init)
        } catch let error as NFCReaderError {
            switch error.code {
            case .readerTransceiveErrorTagConnectionLost, .readerTransceiveErrorRetryExceeded,
                .readerTransceiveErrorSessionInvalidated, .readerTransceiveErrorTagNotConnected,
                .readerSessionInvalidationErrorUserCanceled,
                .readerSessionInvalidationErrorSessionTimeout,
                .readerSessionInvalidationErrorSessionTerminatedUnexpectedly:
                throw error
            default: return []
            }
        }
    }
}

extension NFCNDEFPayload {
    /// The link of a link record, of an absolute URI, or in a smart poster.
    fileprivate var link: String? {
        switch typeNameFormat {
        case .absoluteURI: String(data: type, encoding: .utf8)
        case .nfcWellKnown where type == Data("Sp".utf8):
            NFCNDEFMessage(data: payload)?.records.lazy.compactMap(\.link).first
        default: wellKnownTypeURIPayload()?.absoluteString
        }
    }
}

extension NfcRecord {
    fileprivate init(_ payload: NFCNDEFPayload) {
        let (text, locale) = payload.wellKnownTypeTextPayload()
        let url = payload.link
        self.init(
            text: text,
            url: url,
            language: text == nil ? nil : locale?.identifier,
            kind: text != nil
                ? "text" : url != nil ? "url" : String(decoding: payload.type, as: UTF8.self),
            data: payload.payload
        )
    }
}

extension NfcError {
    fileprivate static let badCommand = NfcError.failed(
        message: "The command is not one of the tag's language.")

    fileprivate init(_ error: any Error) {
        self =
            switch (error as? NFCReaderError)?.code {
            case .readerSessionInvalidationErrorSessionTimeout: .timedOut
            case .readerSessionInvalidationErrorSystemIsBusy: .busy
            case .readerErrorUnsupportedFeature: .unavailable
            case .readerTransceiveErrorTagConnectionLost, .readerTransceiveErrorRetryExceeded,
                .readerTransceiveErrorTagNotConnected:
                .tagLost
            case .ndefReaderSessionErrorTagNotWritable: .readOnly
            case .ndefReaderSessionErrorTagSizeTooSmall: .tooLarge
            default: error as? NfcError ?? .failed(message: error.localizedDescription)
            }
    }
}
