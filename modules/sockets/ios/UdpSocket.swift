import Foundation

/// A UDP socket. The Network framework ties each one to a single other device, so this is the
/// system's own socket, which hears everybody.
final class UdpSocket: OpenSocket, @unchecked Sendable {
    let port: UInt16

    /// Guards what is below, and waits for messages.
    private let queue = DispatchQueue(label: "crosstive.sockets.udp")
    private let descriptor: Int32
    /// Tells that a message is there. Runs only while somebody waits for one.
    private let messages: any DispatchSourceRead
    private var isListening = false
    private var waiting: [CheckedContinuation<Result<Datagram?, SocketsError>, Never>] = []
    private var isClosed = false
    /// Ends once the system has the port back.
    private let ending = DispatchGroup()

    init(_ options: UdpOptions?) throws(SocketsError) {
        // A socket of the newer kind speaks both, but IPv4 alone has broadcasts and its own groups.
        let isIPv6 = options?.group.map { $0.contains(":") } ?? (options?.broadcast != true)
        let descriptor = socket(isIPv6 ? AF_INET6 : AF_INET, SOCK_DGRAM, IPPROTO_UDP)
        guard descriptor >= 0 else { throw SocketsError(errno) }
        do throws(SocketsError) {
            port = try Self.prepare(descriptor, options, isIPv6)
        } catch {
            Darwin.close(descriptor)
            throw error
        }
        self.descriptor = descriptor
        messages = DispatchSource.makeReadSource(fileDescriptor: descriptor, queue: queue)
        ending.enter()
        messages.setCancelHandler { [ending] in
            Darwin.close(descriptor)
            ending.leave()
        }
        messages.setEventHandler { [weak self] in self?.take() }
    }

    deinit {
        // A source that never ran must run before it can end.
        if !isListening { messages.resume() }
        messages.cancel()
    }

    func send(_ data: Data, to host: String, _ port: UInt16) async throws(SocketsError) {
        // Looking up a name can take seconds, away from the queue of the messages.
        let address = try await Task.detached { [descriptor] in
            Result { () throws(SocketsError) in try Address(host, port, like: descriptor) }
        }.value.get()
        let failure: SocketsError? = await withCheckedContinuation { continuation in
            queue.async {
                guard !self.isClosed else { return continuation.resume(returning: .closed) }
                let sent = data.withUnsafeBytes { bytes in
                    address.withPointer {
                        sendto(self.descriptor, bytes.baseAddress, bytes.count, 0, $0, $1)
                    }
                }
                continuation.resume(returning: sent < 0 ? SocketsError(errno) : nil)
            }
        }
        if let failure { throw failure }
    }

    /// The next message, or `nil` after `close`.
    func receive() async throws(SocketsError) -> Datagram? {
        let result: Result<Datagram?, SocketsError> = await withCheckedContinuation {
            continuation in
            queue.async {
                guard !self.isClosed else { return continuation.resume(returning: .success(nil)) }
                self.waiting.append(continuation)
                self.listen(true)
            }
        }
        return try result.get()
    }

    func close() {
        queue.async {
            guard !self.isClosed else { return }
            self.isClosed = true
            self.listen(true)
            self.messages.cancel()
            for continuation in self.waiting { continuation.resume(returning: .success(nil)) }
            self.waiting = []
        }
    }

    func gone() async {
        await withCheckedContinuation { continuation in
            ending.notify(queue: queue) { continuation.resume() }
        }
    }

    /// Messages wait in the system while nobody asks for them.
    private func listen(_ listens: Bool) {
        guard listens != isListening else { return }
        isListening = listens
        if listens { messages.resume() } else { messages.suspend() }
    }

    private func take() {
        guard !waiting.isEmpty else { return listen(false) }
        var buffer = [UInt8](repeating: 0, count: 65_535)
        var sender = sockaddr_storage()
        var length = socklen_t(MemoryLayout<sockaddr_storage>.size)
        let count = withUnsafeMutablePointer(to: &sender) { storage in
            storage.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                recvfrom(descriptor, &buffer, buffer.count, 0, $0, &length)
            }
        }
        if count < 0, errno == EAGAIN || errno == EINTR { return }
        let result: Result<Datagram?, SocketsError>
        if count < 0 {
            result = .failure(SocketsError(errno))
        } else {
            let from = Address(sender, length)
            result = .success(
                Datagram(data: Data(buffer[..<count]), host: from.host, port: from.port))
        }
        waiting.removeFirst().resume(returning: result)
        if waiting.isEmpty { listen(false) }
    }

    /// Sets the options, takes the port, and returns it.
    private static func prepare(
        _ descriptor: Int32, _ options: UdpOptions?, _ isIPv6: Bool
    ) throws(SocketsError) -> UInt16 {
        func check(_ result: Int32) throws(SocketsError) {
            guard result == 0 else { throw SocketsError(errno) }
        }
        var on: Int32 = 1
        var off: Int32 = 0
        let size = socklen_t(MemoryLayout<Int32>.size)
        try check(fcntl(descriptor, F_SETFL, O_NONBLOCK))
        if isIPv6 {
            try check(setsockopt(descriptor, Int32(IPPROTO_IPV6), IPV6_V6ONLY, &off, size))
        }
        if options?.broadcast == true {
            try check(setsockopt(descriptor, SOL_SOCKET, SO_BROADCAST, &on, size))
        }
        if options?.group != nil {
            // Other apps may listen for the same announcements.
            try check(setsockopt(descriptor, SOL_SOCKET, SO_REUSEPORT, &on, size))
        }
        let any = try Address(isIPv6 ? "::" : "0.0.0.0", options?.port ?? 0, like: descriptor)
        try check(any.withPointer { bind(descriptor, $0, $1) })
        if let group = options?.group {
            var status: Int32
            if isIPv6 {
                var request = ipv6_mreq()
                guard inet_pton(AF_INET6, group, &request.ipv6mr_multiaddr) == 1 else {
                    throw .network(message: "\(group) is no address.")
                }
                status = setsockopt(
                    descriptor, Int32(IPPROTO_IPV6), IPV6_JOIN_GROUP, &request,
                    socklen_t(MemoryLayout<ipv6_mreq>.size))
            } else {
                var request = ip_mreq()
                guard inet_pton(AF_INET, group, &request.imr_multiaddr) == 1 else {
                    throw .network(message: "\(group) is no address.")
                }
                status = setsockopt(
                    descriptor, Int32(IPPROTO_IP), IP_ADD_MEMBERSHIP, &request,
                    socklen_t(MemoryLayout<ip_mreq>.size))
            }
            try check(status)
        }
        var bound = sockaddr_storage()
        var length = socklen_t(MemoryLayout<sockaddr_storage>.size)
        try check(
            withUnsafeMutablePointer(to: &bound) { storage in
                storage.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                    getsockname(descriptor, $0, &length)
                }
            })
        return Address(bound, length).port
    }
}

/// An IP address and a port, as the system's sockets want them.
struct Address: Sendable {
    private var storage: sockaddr_storage
    private let length: socklen_t

    init(_ storage: sockaddr_storage, _ length: socklen_t) {
        self.storage = storage
        self.length = length
    }

    /// Looks `host` up, in the kind of addresses that the socket `like` speaks.
    init(_ host: String, _ port: UInt16, like descriptor: Int32) throws(SocketsError) {
        var own = sockaddr_storage()
        var ownLength = socklen_t(MemoryLayout<sockaddr_storage>.size)
        _ = withUnsafeMutablePointer(to: &own) { storage in
            storage.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                getsockname(descriptor, $0, &ownLength)
            }
        }
        var hints = addrinfo()
        let speaksBoth = Int32(own.ss_family) == AF_INET6
        hints.ai_family = speaksBoth ? AF_UNSPEC : AF_INET
        hints.ai_socktype = SOCK_DGRAM
        var found: UnsafeMutablePointer<addrinfo>?
        let status = getaddrinfo(host, String(port), &hints, &found)
        defer { freeaddrinfo(found) }
        guard status == 0, let first = found?.pointee, let address = first.ai_addr else {
            throw .network(message: String(cString: gai_strerror(status)))
        }
        if speaksBoth, first.ai_family == AF_INET {
            self = Self(mapping: address, port)
            return
        }
        storage = sockaddr_storage()
        length = first.ai_addrlen
        withUnsafeMutableBytes(of: &storage) {
            $0.copyMemory(from: UnsafeRawBufferPointer(start: address, count: Int(length)))
        }
    }

    /// An IPv4 address the way a socket for both kinds wants it: `::ffff:192.168.0.2`.
    private init(mapping address: UnsafePointer<sockaddr>, _ port: UInt16) {
        let old = address.withMemoryRebound(to: sockaddr_in.self, capacity: 1) { $0.pointee }
        var new = sockaddr_in6()
        new.sin6_len = UInt8(MemoryLayout<sockaddr_in6>.size)
        new.sin6_family = sa_family_t(AF_INET6)
        new.sin6_port = port.bigEndian
        new.sin6_addr.__u6_addr.__u6_addr32 = (0, 0, UInt32(0xffff).bigEndian, old.sin_addr.s_addr)
        storage = sockaddr_storage()
        length = socklen_t(MemoryLayout<sockaddr_in6>.size)
        withUnsafeMutableBytes(of: &storage) { bytes in
            withUnsafeBytes(of: new) { bytes.copyMemory(from: $0) }
        }
    }

    var port: UInt16 {
        withUnsafeBytes(of: storage) { bytes in
            // Both kinds of address keep it at the same place.
            UInt16(bigEndian: bytes.loadUnaligned(fromByteOffset: 2, as: UInt16.self))
        }
    }

    var host: String {
        var text = [CChar](repeating: 0, count: Int(NI_MAXHOST))
        let status = withPointer {
            getnameinfo($0, $1, &text, socklen_t(text.count), nil, 0, NI_NUMERICHOST)
        }
        guard status == 0 else { return "" }
        let host = String(
            decoding: text.prefix { $0 != 0 }.map(UInt8.init(bitPattern:)), as: UTF8.self)
        return plain(host.hasPrefix("::ffff:") ? String(host.dropFirst(7)) : host)
    }

    func withPointer<T>(_ body: (UnsafePointer<sockaddr>, socklen_t) -> T) -> T {
        withUnsafePointer(to: storage) { storage in
            storage.withMemoryRebound(to: sockaddr.self, capacity: 1) { body($0, length) }
        }
    }
}
