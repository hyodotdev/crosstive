import CrosstiveRuntime
import Foundation

/// The Swift implementation of the Sockets module, on iOS and tvOS.
final class SocketsModule: SocketsSpec {
    private let open = OpenSockets()

    init() {}

    func connect(
        host: String, port: UInt16, options: ConnectOptions?
    ) async throws(SocketsError) -> Connection {
        let stream = try TcpStream(to: host, port: port, secure: options?.secure == true)
        let seconds = max(options?.timeoutMs ?? 30_000, 1) / 1000
        try await stream.start(within: seconds)
        return open.connection(stream)
    }

    func read(id: String) async throws(SocketsError) -> Data? {
        guard let stream = open.find(id, TcpStream.self) else { return nil }
        do {
            return try await stream.read()
        } catch {
            // `close` ended it, which is no failure.
            guard open.find(id, TcpStream.self) != nil else { return nil }
            throw error
        }
    }

    func write(id: String, data: Data) async throws(SocketsError) {
        guard let stream = open.find(id, TcpStream.self) else { throw .closed }
        try await stream.write(data)
    }

    func finish(id: String) async throws(SocketsError) {
        guard let stream = open.find(id, TcpStream.self) else { throw .closed }
        try await stream.finish()
    }

    func listen(port: UInt16?) async throws(SocketsError) -> Endpoint {
        let server = try TcpServer(port: port)
        let port = try await server.start()
        return Endpoint(id: open.add(server), port: port)
    }

    func accept(id: String) async throws(SocketsError) -> Connection? {
        guard let server = open.find(id, TcpServer.self) else { return nil }
        while let stream = try await server.next() {
            // A device that is gone again before its turn is not worth telling.
            guard (try? await stream.start(within: 30)) != nil else { continue }
            guard open.find(id, TcpServer.self) != nil else {
                stream.close()
                return nil
            }
            return open.connection(stream)
        }
        return nil
    }

    func openUdp(options: UdpOptions?) async throws(SocketsError) -> Endpoint {
        let socket = try UdpSocket(options)
        return Endpoint(id: open.add(socket), port: socket.port)
    }

    func send(
        id: String, data: Data, host: String, port: UInt16
    ) async throws(SocketsError) {
        guard let socket = open.find(id, UdpSocket.self) else { throw .closed }
        try await socket.send(data, to: host, port)
    }

    func receive(id: String) async throws(SocketsError) -> Datagram? {
        guard let socket = open.find(id, UdpSocket.self) else { return nil }
        return try await socket.receive()
    }

    func close(id: String) async { open.remove(id)?.close() }

    /// The next JavaScript does not know the IDs.
    func javaScriptStopped() { open.closeAll() }
}

/// Something `close` ends.
protocol OpenSocket: AnyObject, Sendable {
    /// Ends it, and every call that waits for it.
    func close()
}

/// What is open, by its ID.
private final class OpenSockets: @unchecked Sendable {
    private let lock = NSLock()
    private var sockets: [String: any OpenSocket] = [:]

    func add(_ socket: any OpenSocket) -> String {
        let id = UUID().uuidString
        lock.withLock { sockets[id] = socket }
        return id
    }

    func connection(_ stream: TcpStream) -> Connection {
        let (host, port) = stream.remote
        return Connection(id: add(stream), host: host, port: port)
    }

    func find<T>(_ id: String, _: T.Type) -> T? { lock.withLock { sockets[id] as? T } }

    func remove(_ id: String) -> (any OpenSocket)? {
        lock.withLock { sockets.removeValue(forKey: id) }
    }

    func closeAll() {
        let closing = lock.withLock {
            defer { sockets = [:] }
            return Array(sockets.values)
        }
        for socket in closing { socket.close() }
    }
}
