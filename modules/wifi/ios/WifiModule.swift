import CrosstiveRuntime
import NetworkExtension

/// The Swift implementation of the Wifi module.
final class WifiModule: WifiSpec, @unchecked Sendable {
    private let lock = NSLock()
    /// The networks that `join` joined, by the name it got, which may be only the start of one.
    private var found: [String: String] = [:]
    /// For a `join` that still waits for the user while the JavaScript that asked for it ends.
    private let reloads = Stops()

    init() {}

    func canSave() -> Bool {
        #if targetEnvironment(simulator)
            false
        #else
            true
        #endif
    }

    func save(network: WifiCredentials) async throws(WifiError) -> Bool {
        do {
            _ = try await apply(network, once: false)
            return true
        } catch .notJoined {
            return false
        }
    }

    func join(network: WifiCredentials) async throws(WifiError) {
        let call = CallOrder.current
        let wasThere = try await apply(network, once: true)
        guard let current = await Self.joined(network) else {
            // Otherwise iOS could still connect to it later.
            if !wasThere {
                NEHotspotConfigurationManager.shared.removeConfiguration(forSSID: network.name)
            }
            throw .notJoined
        }
        lock.withLock { found[network.name] = current.ssid }
        if reloads.came(after: call) { await leave(name: network.name) }
    }

    /// iOS reports success once it has tried, whether or not it worked, and maybe while it connects.
    private static func joined(_ network: WifiCredentials) async -> NEHotspotNetwork? {
        for attempt in 0..<20 {
            if attempt > 0 { try? await Task.sleep(nanoseconds: 250_000_000) }
            guard let current = await NEHotspotNetwork.fetchCurrent() else { continue }
            let isRight =
                network.isPrefix == true
                ? current.ssid.hasPrefix(network.name) : current.ssid == network.name
            if isRight { return current }
        }
        return nil
    }

    func leave(name: String) async {
        let names = Set([name, lock.withLock { found.removeValue(forKey: name) ?? name }])
        for name in names {
            NEHotspotConfigurationManager.shared.removeConfiguration(forSSID: name)
        }
    }

    /// The next JavaScript does not know what this one joined.
    func javaScriptStopped() {
        reloads.add()
        let names = lock.withLock {
            defer { found = [:] }
            return found.flatMap { [$0.key, $0.value] }
        }
        for name in Set(names) {
            NEHotspotConfigurationManager.shared.removeConfiguration(forSSID: name)
        }
    }

    func current() async -> WifiNetwork? {
        await NEHotspotNetwork.fetchCurrent()
            .map { WifiNetwork(name: $0.ssid, accessPoint: $0.bssid, strengthAndroid: nil) }
    }

    /// Returns whether the app had added the network before.
    private func apply(_ network: WifiCredentials, once: Bool) async throws(WifiError) -> Bool {
        guard canSave() else { throw .unavailable }
        let configuration = try Self.configuration(network)
        configuration.joinOnce = once
        configuration.hidden = network.hidden == true
        let manager = NEHotspotConfigurationManager.shared
        let wasThere = await manager.configuredSSIDs().contains(network.name)
        do {
            try await manager.apply(configuration)
            return wasThere
        } catch let error as NSError where error.domain == NEHotspotConfigurationErrorDomain {
            switch NEHotspotConfigurationError(rawValue: error.code) {
            case .alreadyAssociated: return wasThere
            case .userDenied: throw .notJoined
            case .pending, .applicationIsNotInForeground: throw .busy
            case .invalid, .invalidSSID, .invalidSSIDPrefix, .invalidWPAPassphrase:
                throw .invalidInput(message: error.localizedDescription)
            default: throw .failed(message: error.localizedDescription)
            }
        } catch {
            throw .failed(message: error.localizedDescription)
        }
    }

    private static func configuration(_ network: WifiCredentials) throws(WifiError)
        -> NEHotspotConfiguration
    {
        // Longer names do not exist, and iOS stops the app for a wrong password length.
        guard (1...32).contains(network.name.utf8.count) else {
            throw .invalidInput(message: "`name` must have 1 to 32 bytes.")
        }
        guard let password = network.password else {
            return network.isPrefix == true
                ? NEHotspotConfiguration(ssidPrefix: network.name)
                : NEHotspotConfiguration(ssid: network.name)
        }
        guard (8...63).contains(password.utf8.count) else {
            throw .invalidInput(message: "`password` must have 8 to 63 characters.")
        }
        return network.isPrefix == true
            ? NEHotspotConfiguration(
                ssidPrefix: network.name, passphrase: password, isWEP: false)
            : NEHotspotConfiguration(ssid: network.name, passphrase: password, isWEP: false)
    }
}
