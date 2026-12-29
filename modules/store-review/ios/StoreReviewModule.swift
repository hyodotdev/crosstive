import StoreKit
import UIKit

/// The Swift implementation of the StoreReview module.
final class StoreReviewModule: StoreReviewSpec {
    init() {}

    func request() async throws(StoreReviewError) {
        guard await Self.askForReview() else { throw .busy }
    }

    func openStorePage(options: StorePageOptions) async throws(StoreReviewError) {
        let form = options.writeReview == true ? "?action=write-review" : ""
        // The App Store app opens this link itself; Safari opens it where the App Store is missing.
        guard let id = options.appStoreIdIOS, !id.isEmpty,
            id.allSatisfy({ ("0"..."9").contains($0) }),
            let url = URL(string: "https://apps.apple.com/app/id\(id)\(form)")
        else { throw .invalidInput(message: "`appStoreIdIOS` is missing or not a number.") }
        guard let opened = await Self.open(url) else { throw .busy }
        guard opened else { throw .unavailable }
    }

    /// Returns `false` when no scene is on screen to show the prompt in.
    @MainActor
    private static func askForReview() -> Bool {
        guard let scene = foregroundScene() else { return false }
        if #available(iOS 16.0, *) {
            AppStore.requestReview(in: scene)
        } else {
            SKStoreReviewController.requestReview(in: scene)
        }
        return true
    }

    /// Returns whether the system opened `url`, or `nil` when the app is not on screen.
    @MainActor
    private static func open(_ url: URL) async -> Bool? {
        guard let scene = foregroundScene() else { return nil }
        return await scene.open(url, options: nil)
    }

    /// The scene the user sees. A system alert over it leaves it inactive, and it still counts.
    @MainActor
    private static func foregroundScene() -> UIWindowScene? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        return scenes.first { $0.activationState == .foregroundActive }
            ?? scenes.first { $0.activationState == .foregroundInactive }
    }
}
