import Foundation

/// The Swift implementation of the Application module, on iOS and tvOS.
final class ApplicationModule: ApplicationSpec {
    init() {}

    func id() -> String { Bundle.main.bundleIdentifier ?? "" }

    func version() -> String { text("CFBundleShortVersionString") }

    func build() -> String { text("CFBundleVersion") }

    private func text(_ key: String) -> String {
        Bundle.main.object(forInfoDictionaryKey: key) as? String ?? ""
    }
}
