import Foundation
import Network

/// A TCP connection, with TLS or without.
final class TcpStream: OpenSocket, @unchecked Sendable {
    private let connection: NWConnection
    private let secure: Bool
    /// Everything about the connection happens here, one after the other.
    private let queue = DispatchQueue(label: "crosstive.sockets.tcp")

    init(to host: String, port: UInt16, secure: Bool) throws(SocketsError) {
        guard !host.isEmpty, let port = NWEndpoint.Port(rawValue: port), port != .any else {
            throw .unreachable(message: "\(host):\(port) is no address.")
        }
        self.secure = secure
        let tcp = NWProtocolTCP.Options()
        // Small messages go out at once.
        tcp.noDelay = true
        connection = NWConnection(
            host: NWEndpoint.Host(host), port: port,
            using: NWParameters(tls: secure ? NWProtocolTLS.Options() : nil, tcp: tcp))
    }

    /// A connection another device opened.
    init(_ connection: NWConnection) {
        self.connection = connection
        secure = false
    }

    /// The IP address and the port of the other side.
    var remote: (host: String, port: UInt16) {
        let endpoint = connection.currentPath?.remoteEndpoint ?? connection.endpoint
        guard case .hostPort(let host, let port) = endpoint else { return ("", 0) }
        return (text(host), port.rawValue)
    }

    func start(within seconds: Double) async throws(SocketsError) {
        let failure: SocketsError? = await withCheckedContinuation { continuation in
            let answer = Answer(continuation)
            // What to report when the time is up.
            nonisolated(unsafe) var late = SocketsError.timedOut
            connection.stateUpdateHandler = { [connection] state in
                switch state {
                case .ready:
                    answer.give(nil)
                case .waiting(let error):
                    // The question about the local network is on the screen, or was refused.
                    if #available(iOS 14.2, tvOS 14.2, *),
                        connection.currentPath?.unsatisfiedReason == .localNetworkDenied
                    {
                        late = .notAllowed(message: error.localizedDescription)
                    } else {
                        answer.give(SocketsError(error))
                    }
                case .failed(let error): answer.give(SocketsError(error))
                case .cancelled: answer.give(.closed)
                default: break
                }
            }
            queue.asyncAfter(deadline: .now() + seconds) { answer.give(late) }
            connection.start(queue: queue)
        }
        connection.stateUpdateHandler = nil
        guard let failure else { return }
        connection.cancel()
        // A server without TLS may also just hang up.
        if secure, case .closed = failure {
            throw .notTrusted(message: "The server ended the connection during TLS.")
        }
        throw failure
    }

    /// The next bytes, or `nil` when the other side has sent everything.
    func read() async throws(SocketsError) -> Data? {
        let result: Result<Data?, SocketsError> = await withCheckedContinuation { continuation in
            connection.receive(minimumIncompleteLength: 1, maximumLength: 64 * 1024) {
                data, _, isComplete, error in
                if let data, !data.isEmpty {
                    continuation.resume(returning: .success(data))
                } else if let error, !isComplete {
                    continuation.resume(returning: .failure(.ofOpen(error)))
                } else {
                    continuation.resume(returning: .success(nil))
                }
            }
        }
        return try result.get()
    }

    func write(_ data: Data) async throws(SocketsError) {
        guard !data.isEmpty else { return }
        try await send(data, .defaultMessage, isComplete: false)
    }

    func finish() async throws(SocketsError) {
        try await send(nil, .finalMessage, isComplete: true)
    }

    func close() { connection.cancel() }

    private func send(
        _ data: Data?, _ context: NWConnection.ContentContext, isComplete: Bool
    ) async throws(SocketsError) {
        let failure: SocketsError? = await withCheckedContinuation { continuation in
            connection.send(
                content: data, contentContext: context, isComplete: isComplete,
                completion: .contentProcessed {
                    continuation.resume(returning: $0.map(SocketsError.ofOpen))
                })
        }
        if let failure { throw failure }
    }
}

/// Resumes a continuation once, whoever comes first. Used on one queue only.
final class Answer<T: Sendable>: @unchecked Sendable {
    private var continuation: CheckedContinuation<T, Never>?

    init(_ continuation: CheckedContinuation<T, Never>) { self.continuation = continuation }

    func give(_ value: T) {
        continuation?.resume(returning: value)
        continuation = nil
    }
}

/// An address without the name of the interface, which only `fe80::…` cannot do without.
func plain(_ address: String) -> String {
    if address.lowercased().hasPrefix("fe80:") { return address }
    return address.split(separator: "%").first.map(String.init) ?? address
}

/// An IP address as text.
func text(_ host: NWEndpoint.Host) -> String {
    let text =
        switch host {
        case .ipv4(let address): "\(address)"
        // A device that came over IPv4 to a socket for both.
        case .ipv6(let address): address.asIPv4.map { "\($0)" } ?? "\(address)"
        case .name(let name, _): name
        @unknown default: "\(host)"
        }
    return plain(text)
}

extension SocketsError {
    /// What an error of the Network framework means.
    init(_ error: NWError) {
        switch error {
        case .posix(let code): self = SocketsError(code.rawValue)
        case .dns(let code):
            self = .unreachable(message: "The name of the device was not found (\(code)).")
        case .tls(let status):
            let reason = SecCopyErrorMessageString(status, nil) as String?
            self = .notTrusted(message: reason ?? "TLS failed with \(status).")
        default: self = .failed(message: error.localizedDescription)
        }
    }

    /// What an error of an open connection means. TLS trusted the other side already.
    static func ofOpen(_ error: NWError) -> SocketsError {
        if case .tls = error { .closed } else { SocketsError(error) }
    }

    /// What an error number of the system means.
    init(_ number: Int32) {
        let message = String(cString: strerror(number))
        self =
            switch number {
            case ECONNREFUSED: .refused
            case ETIMEDOUT: .timedOut
            case EADDRINUSE: .portInUse
            case EACCES, EPERM: .notAllowed(message: message)
            case EHOSTUNREACH, ENETUNREACH, ENETDOWN, EHOSTDOWN: .unreachable(message: message)
            case ECONNRESET, EPIPE, ENOTCONN, ECANCELED, ECONNABORTED, EBADF: .closed
            default: .failed(message: message)
            }
    }
}
