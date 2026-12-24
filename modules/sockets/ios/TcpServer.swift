import Foundation
import Network

/// Waits for TCP connections of other devices.
final class TcpServer: OpenSocket, @unchecked Sendable {
    private let listener: NWListener
    /// Guards what is below, and runs the listener.
    private let queue = DispatchQueue(label: "crosstive.sockets.server")
    /// Devices that nobody accepted yet.
    private var arrived: [NWConnection] = []
    /// Calls of `accept` that wait for a device.
    private var waiting: [CheckedContinuation<TcpStream?, Never>] = []
    private var failure: SocketsError?
    private var isClosed = false
    /// Whether the system freed the port, and who waits for that.
    private var isGone = false
    private var leaving: [CheckedContinuation<Void, Never>] = []

    init(port: UInt16?) throws(SocketsError) {
        let parameters = NWParameters(tls: nil, tcp: NWProtocolTCP.Options())
        // A port that was just closed is free again at once.
        parameters.allowLocalEndpointReuse = true
        do {
            listener = try NWListener(
                using: parameters, on: port.flatMap(NWEndpoint.Port.init(rawValue:)) ?? .any)
        } catch {
            throw (error as? NWError).map(SocketsError.init)
                ?? .failed(message: error.localizedDescription)
        }
    }

    /// Begins, and returns the port.
    func start() async throws(SocketsError) -> UInt16 {
        let result: Result<UInt16, SocketsError> = await withCheckedContinuation { continuation in
            let answer = Answer(continuation)
            listener.newConnectionHandler = { [weak self] in self?.arrive($0) }
            listener.stateUpdateHandler = { [weak self] state in
                guard let self else { return }
                switch state {
                case .ready: answer.give(.success(self.listener.port?.rawValue ?? 0))
                case .waiting(let error), .failed(let error):
                    answer.give(.failure(SocketsError(error)))
                    self.end(SocketsError(error))
                case .cancelled:
                    answer.give(.failure(.closed))
                    self.isGone = true
                    for continuation in self.leaving { continuation.resume() }
                    self.leaving = []
                default: break
                }
            }
            listener.start(queue: queue)
        }
        return try result.get()
    }

    /// The next device, or `nil` after `close`.
    func next() async throws(SocketsError) -> TcpStream? {
        let stream: TcpStream? = await withCheckedContinuation { continuation in
            queue.async {
                if !self.arrived.isEmpty {
                    continuation.resume(returning: TcpStream(self.arrived.removeFirst()))
                } else if self.isClosed {
                    continuation.resume(returning: nil)
                } else {
                    self.waiting.append(continuation)
                }
            }
        }
        if stream == nil, let failure = queue.sync(execute: { failure }) { throw failure }
        return stream
    }

    func close() { queue.async { self.end(nil) } }

    /// Waits after `close` until the port is free.
    func gone() async {
        await withCheckedContinuation { continuation in
            queue.async {
                if self.isGone {
                    continuation.resume()
                } else {
                    self.leaving.append(continuation)
                }
            }
        }
    }

    private func arrive(_ connection: NWConnection) {
        if waiting.isEmpty {
            arrived.append(connection)
        } else {
            waiting.removeFirst().resume(returning: TcpStream(connection))
        }
    }

    /// `error` is `nil` when the app ended it.
    private func end(_ error: SocketsError?) {
        guard !isClosed else { return }
        isClosed = true
        failure = error
        listener.cancel()
        for connection in arrived { connection.cancel() }
        arrived = []
        for continuation in waiting { continuation.resume(returning: nil) }
        waiting = []
    }
}
