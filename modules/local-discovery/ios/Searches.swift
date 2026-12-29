import CrosstiveRuntime
import Network
import UIKit
import dnssd

/// The searches that run, one for each type.
actor Searches {
    nonisolated let found = Broadcast<Service>(waits: true)
    nonisolated let lost = Broadcast<Service>(waits: true)
    private var searches: [String: Search] = [:]

    private struct Search {
        let browser: NWBrowser
        /// Ends when the search runs, or cannot.
        let start: Task<Result<Void, LocalDiscoveryError>, Never>
    }

    func start(_ type: String) async throws(LocalDiscoveryError) {
        if let running = searches[type] { return try await running.start.value.get() }
        let browser = NWBrowser(for: .bonjour(type: type, domain: nil), using: NWParameters())
        browser.browseResultsChangedHandler = { [found, lost] _, changes in
            for change in changes {
                switch change {
                case .added(let result): Self.service(result).map(found.send)
                case .removed(let result): Self.service(result).map(lost.send)
                default: break
                }
            }
        }
        let states = AsyncStream<NWBrowser.State> { continuation in
            browser.stateUpdateHandler = { [weak self, weak browser] state in
                continuation.yield(state)
                // The app may start again.
                guard case .failed = state, let browser else { return }
                Task { await self?.forget(browser, type) }
            }
        }
        browser.start(queue: DispatchQueue(label: "crosstive.local-discovery"))
        let start = Task { await Self.wait(for: states) }
        searches[type] = Search(browser: browser, start: start)
        do {
            try await start.value.get()
        } catch {
            forget(browser, type)
            throw error
        }
    }

    private func forget(_ browser: NWBrowser, _ type: String) {
        browser.cancel()
        if searches[type]?.browser === browser { searches[type] = nil }
    }

    func stop(_ type: String) {
        searches.removeValue(forKey: type)?.browser.cancel()
        // The next listener wants the services of its own search.
        for services in [found, lost] { services.forget { $0.serviceType == type } }
    }

    func stopAll() {
        for search in searches.values { search.browser.cancel() }
        searches = [:]
        for services in [found, lost] { services.forget { _ in true } }
    }

    /// Returns when the search runs.
    private static func wait(
        for states: AsyncStream<NWBrowser.State>
    ) async -> Result<Void, LocalDiscoveryError> {
        await withTaskGroup(of: Result<Void, LocalDiscoveryError>?.self) { group in
            group.addTask {
                for await state in states {
                    switch state {
                    case .ready, .cancelled: return .success(())
                    case .failed(let error): return .failure(LocalDiscoveryError(error))
                    // The question is on the screen, or the user said no.
                    case .waiting(let error) where LocalDiscoveryError(error) == .permissionDenied:
                        continue
                    case .waiting(let error): return .failure(LocalDiscoveryError(error))
                    default: continue
                    }
                }
                return nil
            }
            group.addTask {
                await refused()
                return .failure(.permissionDenied)
            }
            defer { group.cancelAll() }
            while let result = await group.next() {
                if let result { return result }
            }
            return .success(())
        }
    }

    /// Returns when no question can be open any more. The system does not tell: an app with a
    /// question over it is not active.
    private static func refused() async {
        var active = 0
        while active < 6, !Task.isCancelled {
            try? await Task.sleep(nanoseconds: 500_000_000)
            active = await UIApplication.shared.applicationState == .active ? active + 1 : 0
        }
    }

    private static func service(_ result: NWBrowser.Result) -> Service? {
        guard case .service(let name, let type, _, _) = result.endpoint else { return nil }
        return Service(
            name: name, serviceType: type.hasSuffix(".") ? String(type.dropLast()) : type)
    }
}

extension LocalDiscoveryError {
    /// What an error of the Network framework means.
    init(_ error: NWError) {
        if case .dns(let code) = error {
            self.init(code)
        } else {
            self = .failed(message: error.localizedDescription)
        }
    }

    /// What an error of the system's DNS service means.
    init(_ code: DNSServiceErrorType) {
        switch Int(code) {
        // The first is the user's no, and the second a type that the app did not list.
        case kDNSServiceErr_PolicyDenied, kDNSServiceErr_NoAuth: self = .permissionDenied
        case kDNSServiceErr_NoSuchName, kDNSServiceErr_NoSuchRecord: self = .notFound
        default: self = .failed(message: "The system's DNS service failed with \(code).")
        }
    }
}
