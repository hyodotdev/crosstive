import UIKit

/// What is close to the front of an iPhone. The system turns the screen off while it watches.
@MainActor
enum ProximityReader {
    private static var listeners = 0
    /// Whether the app watches it by itself.
    private static var wasOn = false

    /// A device without the sensor refuses to watch it.
    static var isAvailable: Bool {
        guard listeners == 0 else { return true }
        let device = UIDevice.current
        // An app may watch it by itself.
        let before = device.isProximityMonitoringEnabled
        device.isProximityMonitoringEnabled = true
        defer { device.isProximityMonitoringEnabled = before }
        return device.isProximityMonitoringEnabled
    }

    nonisolated static func changes() -> AsyncStream<Proximity> {
        AsyncStream { continuation in
            let watching = Task { @MainActor in
                guard isAvailable else { return }
                if listeners == 0 { wasOn = UIDevice.current.isProximityMonitoringEnabled }
                listeners += 1
                UIDevice.current.isProximityMonitoringEnabled = true
                defer {
                    listeners -= 1
                    if listeners == 0 { UIDevice.current.isProximityMonitoringEnabled = wasOn }
                }
                continuation.yield(now)
                let changes = NotificationCenter.default.notifications(
                    named: UIDevice.proximityStateDidChangeNotification
                ).map { _ in }
                for await _ in changes { continuation.yield(now) }
            }
            continuation.onTermination = { _ in watching.cancel() }
        }
    }

    private static var now: Proximity {
        Proximity(
            isNear: UIDevice.current.proximityState, at: Date().timeIntervalSince1970 * 1000)
    }
}
