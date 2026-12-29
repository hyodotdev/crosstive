import Foundation
import dnssd

/// What others can find of this app.
actor Announcements {
    private var running: [Service: Registration] = [:]
    /// The one before ends first, since they begin one after the other.
    private var last: Task<Void, Never>?

    func add(
        _ name: String, _ type: String, _ port: UInt16, _ details: [String: String]
    ) async throws(LocalDiscoveryError) -> Service {
        guard !name.isEmpty else { throw .invalidInput(message: "The name is empty.") }
        guard port != 0 else { throw .invalidInput(message: "The port is 0.") }
        let registration = Registration(name, type, port, try Details.write(details))
        let task = Task { [last] in
            await last?.value
            return await begin(registration)
        }
        last = Task { _ = await task.value }
        return try await task.value.get()
    }

    private func begin(
        _ registration: Registration
    ) async -> Result<Service, LocalDiscoveryError> {
        // The system does not answer a service that it began to announce a moment ago.
        for (service, other) in running where other.isLike(registration) { remove(service) }
        let result = await registration.begin()
        if case .success(let service) = result { running[service] = registration }
        return result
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
    private let name: String
    private let type: String
    private let port: UInt16
    private let details: Data

    init(_ name: String, _ type: String, _ port: UInt16, _ details: Data) {
        self.name = name
        self.type = type
        self.port = port
        self.details = details
    }

    func isLike(_ other: Registration) -> Bool {
        name == other.name && type == other.type && port == other.port
    }

    func begin() async -> Result<Service, LocalDiscoveryError> {
        await withCheckedContinuation { continuation in
            queue.async {
                self.continuation = continuation
                self.register()
            }
        }
    }

    /// The system knows it ended once this returns, so that the same one may begin again.
    func end() {
        queue.sync {
            if let request = self.request { DNSServiceRefDeallocate(request) }
            self.request = nil
        }
    }

    private func register() {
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
                throw .invalidInput(message: "The name of a detail is plain letters without `=`.")
            }
            let entry = Data("\(name)=\(value)".utf8)
            guard entry.count <= 255 else {
                throw .invalidInput(message: "A detail and its name have at most 254 bytes.")
            }
            data.append(UInt8(entry.count))
            data.append(entry)
        }
        // Android's limit.
        guard data.count <= 1300 else {
            throw .invalidInput(message: "All details together have at most 1300 bytes.")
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
