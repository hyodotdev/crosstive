import CrosstiveRuntime
import Network
import UIKit
import dnssd

/// The searches that run, one for each type.
actor Searches {
    nonisolated let found = Broadcast<Service>(waits: true)
    nonisolated let lost = Broadcast<Service>(waits: true)
    private var browsers: [String: NWBrowser] = [:]

    func start(_ type: String) async throws(LocalDiscoveryError) {
        guard browsers[type] == nil else { return }
        let browser = NWBrowser(for: .bonjour(type: type, domain: nil), using: NWParameters())
        browsers[type] = browser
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
        do {
            try await Self.wait(for: states)
        } catch {
            forget(browser, type)
            throw error
        }
    }

    private func forget(_ browser: NWBrowser, _ type: String) {
        browser.cancel()
        if browsers[type] === browser { browsers[type] = nil }
    }

    func stop(_ type: String) {
        browsers.removeValue(forKey: type)?.cancel()
        // The next listener wants the services of its own search.
        for services in [found, lost] { services.forget { $0.serviceType == type } }
    }

    func stopAll() {
        for browser in browsers.values { browser.cancel() }
        browsers = [:]
        for services in [found, lost] { services.forget { _ in true } }
    }

    /// Returns when the search runs.
    private static func wait(
        for states: AsyncStream<NWBrowser.State>
    ) async throws(LocalDiscoveryError) {
        let result = await withTaskGroup(of: Result<Void, LocalDiscoveryError>?.self) { group in
            group.addTask {
                for await state in states {
                    switch state {
                    case .ready, .cancelled: return .success(())
                    case .failed(let error): return .failure(LocalDiscoveryError(error))
                    // The question is on the screen, or the user said no.
                    case .waiting(let error) where LocalDiscoveryError(error) == .notAllowed:
                        continue
                    case .waiting(let error): return .failure(LocalDiscoveryError(error))
                    default: continue
                    }
                }
                return nil
            }
            group.addTask {
                await refused()
                return .failure(.notAllowed)
            }
            defer { group.cancelAll() }
            while let result = await group.next() {
                if let result { return result }
            }
            return .success(())
        }
        try result.get()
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
        case kDNSServiceErr_PolicyDenied, kDNSServiceErr_NoAuth: self = .notAllowed
        case kDNSServiceErr_NoSuchName, kDNSServiceErr_NoSuchRecord: self = .notFound
        default: self = .failed(message: "The system's DNS service failed with \(code).")
        }
    }
}
