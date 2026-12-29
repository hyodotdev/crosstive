import Darwin
import Foundation
import Network

#if os(iOS)
    import CoreTelephony
#endif

/// The Swift implementation of the Network module, on iOS and tvOS.
final class NetworkModule: NetworkSpec {
    private let paths = PathWatcher()

    init() {}

    func state() async -> NetworkState {
        PathWatcher.state(of: await paths.current())
    }

    func ipAddress() async -> String? {
        let path = await paths.current()
        guard path.status == .satisfied, let preferred = path.availableInterfaces.first else {
            return nil
        }
        return Self.address(of: preferred.name)
    }

    func changed() -> AsyncStream<NetworkState> {
        paths.changes()
    }

    #if os(iOS)
        func cellular() async -> CellularNetwork? {
            let info = CTTelephonyNetworkInfo()
            let radios = info.serviceCurrentRadioAccessTechnology ?? [:]
            let radio = info.dataServiceIdentifier.flatMap { radios[$0] } ?? radios.values.first
            guard let radio else { return nil }
            return CellularNetwork(
                generation: Self.generation(radio), carrierAndroid: nil, countryAndroid: nil,
                operatorCodeAndroid: nil)
        }

        private static func generation(_ radio: String) -> CellularGeneration? {
            switch radio {
            case CTRadioAccessTechnologyNR, CTRadioAccessTechnologyNRNSA: .fifth
            case CTRadioAccessTechnologyLTE: .fourth
            case CTRadioAccessTechnologyWCDMA, CTRadioAccessTechnologyHSDPA,
                CTRadioAccessTechnologyHSUPA, CTRadioAccessTechnologyeHRPD,
                CTRadioAccessTechnologyCDMAEVDORev0, CTRadioAccessTechnologyCDMAEVDORevA,
                CTRadioAccessTechnologyCDMAEVDORevB:
                .third
            case CTRadioAccessTechnologyGPRS, CTRadioAccessTechnologyEdge,
                CTRadioAccessTechnologyCDMA1x:
                .second
            default: nil
            }
        }
    #endif

    /// The interface's IPv4 address, else its first IPv6 address that is not link-local.
    private static func address(of interface: String) -> String? {
        var list: UnsafeMutablePointer<ifaddrs>?
        guard getifaddrs(&list) == 0 else { return nil }
        defer { freeifaddrs(list) }
        var ipv6: String?
        var next = list
        while let entry = next?.pointee {
            next = entry.ifa_next
            guard entry.ifa_flags & UInt32(IFF_UP) != 0,
                String(cString: entry.ifa_name) == interface,
                let address = entry.ifa_addr
            else { continue }
            switch Int32(address.pointee.sa_family) {
            case AF_INET:
                if let text = numericHost(address) { return text }
            case AF_INET6 where ipv6 == nil && !isLinkLocal(address):
                ipv6 = numericHost(address)
            default:
                continue
            }
        }
        return ipv6
    }

    /// fe80::/10, which only reaches the same link.
    private static func isLinkLocal(_ address: UnsafeMutablePointer<sockaddr>) -> Bool {
        address.withMemoryRebound(to: sockaddr_in6.self, capacity: 1) { ipv6 in
            let bytes = ipv6.pointee.sin6_addr.__u6_addr.__u6_addr8
            return bytes.0 == 0xfe && bytes.1 & 0xc0 == 0x80
        }
    }

    private static func numericHost(_ address: UnsafeMutablePointer<sockaddr>) -> String? {
        var host = [CChar](repeating: 0, count: Int(NI_MAXHOST))
        let status = getnameinfo(
            address, socklen_t(address.pointee.sa_len), &host, socklen_t(host.count), nil, 0,
            NI_NUMERICHOST)
        guard status == 0 else { return nil }
        let bytes = host.prefix { $0 != 0 }.map { UInt8(bitPattern: $0) }
        return String(decoding: bytes, as: UTF8.self)
    }
}

/// One monitor of the path the app's traffic takes, running while a call waits
/// for the path or a listener is subscribed. Its fields are used only on `queue`.
private final class PathWatcher: @unchecked Sendable {
    private let queue = DispatchQueue(label: "io.github.hyodotdev.crosstive.network")
    private var monitor: NWPathMonitor?
    /// The running monitor's last path; `nil` until its first one.
    private var latest: NWPath?
    private var waiting: [CheckedContinuation<NWPath, Never>] = []
    private var listeners: [UUID: AsyncStream<NetworkState>.Continuation] = [:]

    func current() async -> NWPath {
        await withCheckedContinuation { continuation in
            queue.async { [self] in
                if let latest {
                    continuation.resume(returning: latest)
                } else {
                    waiting.append(continuation)
                    start()
                }
            }
        }
    }

    /// Changes only: the path when a listener subscribes is where it starts from.
    func changes() -> AsyncStream<NetworkState> {
        AsyncStream { continuation in
            let id = UUID()
            continuation.onTermination = { [weak self] _ in
                guard let self else { return }
                queue.async { self.stopListening(id) }
            }
            queue.async { [self] in
                listeners[id] = continuation
                start()
            }
        }
    }

    private func start() {
        guard monitor == nil else { return }
        let started = NWPathMonitor()
        // The monitor reports the current path at once, then each change.
        started.pathUpdateHandler = { [weak self] path in self?.receive(path) }
        started.start(queue: queue)
        monitor = started
    }

    private func receive(_ path: NWPath) {
        let state = Self.state(of: path)
        // A new monitor's first path is the state now, not a change.
        let isChange = latest.map { Self.state(of: $0) != state } ?? false
        latest = path
        let answered = waiting
        waiting = []
        for continuation in answered {
            continuation.resume(returning: path)
        }
        if isChange {
            for listener in listeners.values {
                listener.yield(state)
            }
        }
        stopIfIdle()
    }

    private func stopListening(_ id: UUID) {
        listeners[id] = nil
        stopIfIdle()
    }

    /// A stopped monitor cannot start again, so the next caller makes a new one.
    private func stopIfIdle() {
        guard listeners.isEmpty, waiting.isEmpty, let running = monitor else { return }
        running.pathUpdateHandler = nil
        running.cancel()
        monitor = nil
        latest = nil
    }

    static func state(of path: NWPath) -> NetworkState {
        let connected = path.status == .satisfied
        return NetworkState(
            connected: connected,
            // The system does not tell whether the path reaches the internet.
            internetReachable: nil,
            kind: connected ? kind(of: path) : .none,
            expensive: path.isExpensive,
            constrained: path.isConstrained
        )
    }

    /// Names of the tunnel interfaces VPNs use: Network Extension, IKEv2, and PPP.
    private static let tunnelPrefixes = ["utun", "ipsec", "ppp"]

    /// The kind of the path's first interface, which is the one it prefers.
    private static func kind(of path: NWPath) -> NetworkKind {
        guard let preferred = path.availableInterfaces.first else { return .other }
        switch preferred.type {
        case .wifi:
            return .wifi
        case .cellular:
            return .cellular
        case .wiredEthernet:
            return .ethernet
        case .other where tunnelPrefixes.contains(where: preferred.name.hasPrefix):
            // The system has no VPN flag; a tunnel the path prefers carries the traffic.
            return .vpn
        case .other, .loopback:
            return .other
        @unknown default:
            return .other
        }
    }
}
