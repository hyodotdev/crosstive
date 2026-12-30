import CrosstiveRuntime
import Foundation

/// The Swift implementation of the Sockets module, on iOS and tvOS.
final class SocketsModule: SocketsSpec {
    private let open = OpenSockets()

    init() {}

    func connect(
        host: String, port: UInt16, options: ConnectOptions?
    ) async throws(SocketsError) -> Connection {
        let page = open.page
        let stream = try TcpStream(to: host, port: port, secure: options?.secure == true)
        let seconds = max(options?.timeoutMs ?? 30_000, 1) / 1000
        try await stream.start(within: seconds)
        return try open.connection(stream, for: page)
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
        let page = open.page
        let server = try TcpServer(port: port)
        let port = try await server.start()
        return Endpoint(id: try open.add(server, for: page), port: port)
    }

    func accept(id: String) async throws(SocketsError) -> Connection? {
        let page = open.page
        guard let server = open.find(id, TcpServer.self) else { return nil }
        while let stream = try await server.next() {
            // A device that is gone again before its turn is not worth telling.
            guard (try? await stream.start(within: 30)) != nil else { continue }
            guard open.find(id, TcpServer.self) != nil else {
                stream.close()
                return nil
            }
            return try open.connection(stream, for: page)
        }
        return nil
    }

    func openUdp(options: UdpOptions?) async throws(SocketsError) -> Endpoint {
        let socket = try UdpSocket(options)
        return Endpoint(id: try open.add(socket, for: open.page), port: socket.port)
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

    func close(id: String) async {
        let socket = open.remove(id)
        socket?.close()
        await socket?.gone()
    }

    /// The next JavaScript does not know the IDs.
    func javaScriptStopped() { open.closeAll() }
}

/// Something `close` ends.
protocol OpenSocket: AnyObject, Sendable {
    /// Ends it, and every call that waits for it.
    func close()
    /// Returns once the port of a closed one is free.
    func gone() async
}

extension OpenSocket {
    func gone() async {}
}

/// What is open, by its ID.
private final class OpenSockets: @unchecked Sendable {
    private let lock = NSLock()
    private var sockets: [String: any OpenSocket] = [:]
    private var pages = 0

    /// Which JavaScript runs. What one of them asked for is not left open for the next.
    var page: Int { lock.withLock { pages } }

    func add(_ socket: any OpenSocket, for page: Int) throws(SocketsError) -> String {
        let id = UUID().uuidString
        let isAdded = lock.withLock {
            guard page == pages else { return false }
            sockets[id] = socket
            return true
        }
        guard isAdded else {
            socket.close()
            throw .closed
        }
        return id
    }

    func connection(_ stream: TcpStream, for page: Int) throws(SocketsError) -> Connection {
        let (host, port) = stream.remote
        return Connection(id: try add(stream, for: page), host: host, port: port)
    }

    func find<T>(_ id: String, _: T.Type) -> T? { lock.withLock { sockets[id] as? T } }

    func remove(_ id: String) -> (any OpenSocket)? {
        lock.withLock { sockets.removeValue(forKey: id) }
    }

    func closeAll() {
        let closing = lock.withLock {
            defer { sockets = [:] }
            pages += 1
            return Array(sockets.values)
        }
        for socket in closing { socket.close() }
    }
}
