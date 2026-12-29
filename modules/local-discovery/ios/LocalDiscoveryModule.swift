import CrosstiveRuntime
import Foundation
import UIKit

/// The Swift implementation of the LocalDiscovery module, on iOS and tvOS.
final class LocalDiscoveryModule: LocalDiscoverySpec {
    private let searches = Searches()
    private let announcements = Announcements()
    /// For an `announce` that still begins while the JavaScript that asked for it ends.
    private let reloads = Stops()

    init() {}

    func startSearch(serviceType: String) async throws(LocalDiscoveryError) {
        try await searches.start(try ServiceType(serviceType).text)
    }

    func stopSearch(serviceType: String) async { await searches.stop(serviceType) }

    func resolve(service: Service) async throws(LocalDiscoveryError) -> ServiceAddress {
        let type = try ServiceType(service.serviceType)
        return try await Resolver.resolve(service.name, type.text)
    }

    func announce(options: Announcement) async throws(LocalDiscoveryError) -> Service {
        let call = CallOrder.current
        let type = try ServiceType(options.serviceType)
        let name: String
        if let given = options.name { name = given } else { name = await UIDevice.current.name }
        let service = try await announcements.add(
            name, type.text, options.port, options.details ?? [:])
        if reloads.came(after: call) { await announcements.remove(service) }
        return service
    }

    func stopAnnouncing(service: Service) async { await announcements.remove(service) }

    func found() -> AsyncStream<Service> { searches.found.stream() }
    func lost() -> AsyncStream<Service> { searches.lost.stream() }

    /// The next JavaScript starts with nothing running.
    func javaScriptStopped() {
        reloads.add()
        Task {
            await searches.stopAll()
            await announcements.removeAll()
        }
    }
}

/// A service type that the system takes, such as `_ipp._tcp`.
struct ServiceType {
    let text: String

    init(_ text: String) throws(LocalDiscoveryError) {
        let pattern = "^_[A-Za-z0-9]([A-Za-z0-9-]{0,13}[A-Za-z0-9])?\\._(tcp|udp)\\z"
        guard text.range(of: pattern, options: .regularExpression) != nil else {
            throw .invalidInput(
                message: "`\(text)` is no service type, such as `_http._tcp`.")
        }
        self.text = text
    }
}
