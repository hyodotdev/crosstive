import Foundation
import dnssd

/// Asks the system's DNS service for the address of a service. The Network framework tells it
/// only of a connection that is open.
final class Resolver: @unchecked Sendable {
    /// The system answers here, one after the other.
    private let queue = DispatchQueue(label: "crosstive.local-discovery.resolve")
    private var requests: [DNSServiceRef] = []
    private var continuation:
        CheckedContinuation<Result<ServiceAddress, LocalDiscoveryError>, Never>?
    private var port: UInt16 = 0
    private var details: [String: String] = [:]
    /// An IPv6 address, for when no IPv4 one comes.
    private var other: String?

    static func resolve(
        _ name: String, _ type: String
    ) async throws(LocalDiscoveryError) -> ServiceAddress {
        let resolver = Resolver()
        let result = await withCheckedContinuation { continuation in
            resolver.queue.async {
                resolver.continuation = continuation
                resolver.ask(name, type)
            }
            // Holds the resolver until its answer.
            resolver.queue.asyncAfter(deadline: .now() + 10) { resolver.end(.failure(.notFound)) }
        }
        return try result.get()
    }

    private var context: UnsafeMutableRawPointer { Unmanaged.passUnretained(self).toOpaque() }

    private func ask(_ name: String, _ type: String) {
        run {
            DNSServiceResolve(
                &$0, 0, 0, name, type, "local.",
                { _, _, interface, error, _, host, port, length, text, context in
                    let resolver = Unmanaged<Resolver>.fromOpaque(context!).takeUnretainedValue()
                    guard error == kDNSServiceErr_NoError, let host else {
                        return resolver.end(.failure(LocalDiscoveryError(error)))
                    }
                    resolver.port = UInt16(bigEndian: port)
                    resolver.details = Details.read(
                        Data(UnsafeBufferPointer(start: text, count: text == nil ? 0 : Int(length)))
                    )
                    resolver.lookUp(host, interface)
                }, context)
        }
    }

    private func lookUp(_ host: UnsafePointer<CChar>, _ interface: UInt32) {
        // The service may answer again before it is found.
        guard continuation != nil, requests.count == 1 else { return }
        run {
            DNSServiceGetAddrInfo(
                &$0, 0, interface,
                DNSServiceProtocol(kDNSServiceProtocol_IPv4 | kDNSServiceProtocol_IPv6), host,
                { _, flags, _, error, _, address, _, context in
                    let resolver = Unmanaged<Resolver>.fromOpaque(context!).takeUnretainedValue()
                    let hasMore = flags & DNSServiceFlags(kDNSServiceFlagsMoreComing) != 0
                    resolver.take(error == kDNSServiceErr_NoError ? address : nil, hasMore)
                }, context)
        }
    }

    private func take(_ address: UnsafePointer<sockaddr>?, _ hasMore: Bool) {
        if let address, let text = Self.text(address) {
            if Int32(address.pointee.sa_family) == AF_INET { return end(.success(found(text))) }
            other = other ?? text
        }
        guard !hasMore, let other else { return }
        // IPv4 may still come, in a message of its own.
        queue.asyncAfter(deadline: .now() + 0.3) { self.end(.success(self.found(other))) }
    }

    private func found(_ host: String) -> ServiceAddress {
        ServiceAddress(host: host, port: port, details: details)
    }

    private func run(_ start: (inout DNSServiceRef?) -> DNSServiceErrorType) {
        var request: DNSServiceRef?
        let error = start(&request)
        guard error == kDNSServiceErr_NoError, let request else {
            return end(.failure(LocalDiscoveryError(error)))
        }
        requests.append(request)
        DNSServiceSetDispatchQueue(request, queue)
    }

    private func end(_ result: Result<ServiceAddress, LocalDiscoveryError>) {
        guard let continuation else { return }
        self.continuation = nil
        requests.forEach(DNSServiceRefDeallocate)
        continuation.resume(returning: result)
    }

    private static func text(_ address: UnsafePointer<sockaddr>) -> String? {
        var text = [CChar](repeating: 0, count: Int(NI_MAXHOST))
        let status = getnameinfo(
            address, socklen_t(address.pointee.sa_len), &text, socklen_t(text.count), nil, 0,
            NI_NUMERICHOST)
        guard status == 0 else { return nil }
        return String(decoding: text.prefix { $0 != 0 }.map(UInt8.init(bitPattern:)), as: UTF8.self)
    }
}
