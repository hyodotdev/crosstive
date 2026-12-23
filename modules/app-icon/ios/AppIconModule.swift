import CrosstiveRuntime
import UIKit

/// The Swift implementation of the AppIcon module.
@MainActor
final class AppIconModule: AppIconSpec {
    nonisolated init() {}

    /// The build lists every icon of the asset catalog here.
    nonisolated func names() -> [String] {
        let icons = Bundle.main.object(forInfoDictionaryKey: "CFBundleIcons") as? [String: Any]
        let alternates = icons?["CFBundleAlternateIcons"] as? [String: Any]
        return alternates?.keys.sorted() ?? []
    }

    func current() async -> String? { UIApplication.shared.alternateIconName }

    func set(name: String?) async throws(AppIconError) {
        let app = UIApplication.shared
        guard name != app.alternateIconName else { return }
        if let name, !names().contains(name) { throw .notFound }
        guard await AppScreen.ready() != nil else { throw .notVisible }
        do { try await app.setAlternateIconName(name) } catch {
            throw .failed(message: error.localizedDescription)
        }
    }
}
