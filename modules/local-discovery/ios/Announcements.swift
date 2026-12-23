import Foundation
import dnssd

/// What others can find of this app.
actor Announcements {
    private var running: [Service: Registration] = [:]

    func add(
        _ name: String, _ type: String, _ port: UInt16, _ details: [String: String]
    ) async throws(LocalDiscoveryError) -> Service {
        guard !name.isEmpty else { throw .failed(message: "The name is empty.") }
        guard port != 0 else { throw .failed(message: "The port is 0.") }
        let registration = Registration()
        let service = try await registration.begin(name, type, port, try Details.write(details))
        running[service] = registration
        return service
    }

    func remove(_ service: Service) { running.removeValue(forKey: service)?.end() }

    func removeAll() {
        for registration in running.values { registration.end() }
        running = [:]
    }
}

extension Service: Hashable {
    public func hash(into hasher: inout Hasher) {
        hasher.combine(name)
        hasher.combine(serviceType)
    }
}

/// One service that the system announces for the app, on any port. `NWListener` would announce
/// only its own.
final class Registration: @unchecked Sendable {
    private let queue = DispatchQueue(label: "crosstive.local-discovery.announce")
    private var request: DNSServiceRef?
    private var continuation: CheckedContinuation<Result<Service, LocalDiscoveryError>, Never>?

    func begin(
        _ name: String, _ type: String, _ port: UInt16, _ details: Data
    ) async throws(LocalDiscoveryError) -> Service {
        let result = await withCheckedContinuation { continuation in
            queue.async {
                self.continuation = continuation
                self.register(name, type, port, details)
            }
        }
        return try result.get()
    }

    func end() {
        queue.async {
            if let request = self.request { DNSServiceRefDeallocate(request) }
            self.request = nil
        }
    }

    private func register(_ name: String, _ type: String, _ port: UInt16, _ details: Data) {
        let error = details.withUnsafeBytes { bytes in
            DNSServiceRegister(
                &request, 0, 0, name, type, nil, nil, port.bigEndian, UInt16(bytes.count),
                bytes.baseAddress,
                { _, _, error, name, type, _, context in
                    let registration = Unmanaged<Registration>.fromOpaque(context!)
                        .takeUnretainedValue()
                    guard error == kDNSServiceErr_NoError, let name, let type else {
                        return registration.answer(.failure(LocalDiscoveryError(error)))
                    }
                    let kind = String(cString: type)
                    registration.answer(
                        .success(
                            Service(
                                name: String(cString: name),
                                serviceType: kind.hasSuffix(".") ? String(kind.dropLast()) : kind)))
                }, Unmanaged.passUnretained(self).toOpaque())
        }
        guard error == kDNSServiceErr_NoError, let request else {
            return answer(.failure(LocalDiscoveryError(error)))
        }
        DNSServiceSetDispatchQueue(request, queue)
    }

    private func answer(_ result: Result<Service, LocalDiscoveryError>) {
        continuation?.resume(returning: result)
        continuation = nil
        if case .failure = result, let request {
            DNSServiceRefDeallocate(request)
            self.request = nil
        }
    }
}

/// The text that goes with a service: `name=value` entries, each after a byte with its length.
enum Details {
    static func write(_ details: [String: String]) throws(LocalDiscoveryError) -> Data {
        var data = Data()
        for (name, value) in details.sorted(by: { $0.key < $1.key }) {
            let isName = !name.isEmpty && name.utf8.allSatisfy { 32...126 ~= $0 && $0 != 61 }
            guard isName else {
                throw .failed(message: "The name of a detail is plain letters without `=`.")
            }
            let entry = Data("\(name)=\(value)".utf8)
            guard entry.count <= 255 else {
                throw .failed(message: "A detail and its name have at most 254 bytes.")
            }
            data.append(UInt8(entry.count))
            data.append(entry)
        }
        // Android's limit.
        guard data.count <= 1300 else {
            throw .failed(message: "All details together have at most 1300 bytes.")
        }
        // The format does not allow nothing at all.
        return data.isEmpty ? Data([0]) : data
    }

    static func read(_ data: Data) -> [String: String] {
        var details: [String: String] = [:]
        var rest = data[...]
        while let count = rest.popFirst() {
            let entry = rest.prefix(Int(count))
            rest = rest.dropFirst(Int(count))
            let name = entry.prefix { $0 != UInt8(ascii: "=") }
            guard !name.isEmpty,
                let value = String(data: entry.dropFirst(name.count + 1), encoding: .utf8)
            else { continue }
            details[String(decoding: name, as: UTF8.self)] = value
        }
        return details
    }
}
