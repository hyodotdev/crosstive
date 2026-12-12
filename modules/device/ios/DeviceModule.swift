import Foundation
import UIKit

#if os(iOS)
    import LocalAuthentication
#endif

/// The Swift implementation of the Device module, on iOS and tvOS.
final class DeviceModule: DeviceSpec {
    init() {
        #if os(iOS)
            // The device reports no battery values until monitoring is on.
            UIDevice.current.isBatteryMonitoringEnabled = true
        #endif
    }

    func model() -> String {
        // The simulator reports the host's machine; the model it stands for
        // is in its environment.
        if let simulated = ProcessInfo.processInfo.environment["SIMULATOR_MODEL_IDENTIFIER"] {
            return simulated
        }
        var system = utsname()
        uname(&system)
        return withUnsafeBytes(of: &system.machine) { machine in
            String(decoding: machine.prefix { $0 != 0 }, as: UTF8.self)
        }
    }

    func system() -> SystemInfo {
        SystemInfo(name: UIDevice.current.systemName, version: UIDevice.current.systemVersion)
    }

    func isSimulator() -> Bool {
        #if targetEnvironment(simulator)
            true
        #else
            false
        #endif
    }

    #if os(iOS)
        func idfvIOS() -> String? {
            UIDevice.current.identifierForVendor?.uuidString
        }

        func battery() -> BatteryState {
            let device = UIDevice.current
            return BatteryState(
                // The level is negative when the device does not report it.
                level: device.batteryLevel < 0 ? nil : device.batteryLevel,
                charging: device.batteryState == .charging || device.batteryState == .full
            )
        }

        private static let batteryNotifications = [
            UIDevice.batteryLevelDidChangeNotification,
            UIDevice.batteryStateDidChangeNotification,
        ]

        func batteryChanged() -> AsyncStream<BatteryState> {
            AsyncStream { continuation in
                let observers = Self.batteryNotifications.map { name in
                    NotificationCenter.default.addObserver(forName: name, object: nil, queue: nil) {
                        [weak self] _ in
                        if let self { continuation.yield(self.battery()) }
                    }
                }
                continuation.onTermination = { _ in
                    for observer in observers {
                        NotificationCenter.default.removeObserver(observer)
                    }
                }
            }
        }

        func authenticate(reason: String) async throws(DeviceError) -> Bool {
            // The system raises an exception for a prompt with no text.
            guard !reason.isEmpty else {
                throw .authenticationFailed(message: "`reason` is empty.")
            }
            let context = LAContext()
            var unavailable: NSError?
            guard
                context.canEvaluatePolicy(
                    .deviceOwnerAuthenticationWithBiometrics, error: &unavailable)
            else {
                throw Self.error(from: unavailable)
            }
            do {
                return try await context.evaluatePolicy(
                    .deviceOwnerAuthenticationWithBiometrics,
                    localizedReason: reason
                )
            } catch let error as LAError where Self.declined.contains(error.code) {
                return false
            } catch {
                throw Self.error(from: error)
            }
        }

        /// Outcomes where the prompt worked and the user did not confirm.
        private static let declined: Set<LAError.Code> = [
            .authenticationFailed, .userCancel, .userFallback, .systemCancel, .appCancel,
        ]

        private static func error(from error: Error?) -> DeviceError {
            switch (error as? LAError)?.code {
            case .biometryNotAvailable, .passcodeNotSet: .biometricsUnavailable
            case .biometryNotEnrolled: .biometricsNotEnrolled
            default: .authenticationFailed(message: error?.localizedDescription ?? "unknown error")
            }
        }
    #else
        // An Apple TV runs on mains power and never reports a battery.
        func battery() -> BatteryState {
            BatteryState(level: nil, charging: true)
        }
    #endif
}
