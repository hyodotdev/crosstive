#if os(iOS)
    import UIKit

    /// What the app shows now, for a module that opens a screen of its own.
    public enum AppScreen {
        /// The controller to present on, over everything in the foreground scene. `nil` while the
        /// app is in the background, or the topmost screen is closing.
        @MainActor public static var top: UIViewController? {
            let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            let window = scenes.first { $0.activationState == .foregroundActive }?.keyWindow
            var controller = window?.rootViewController
            while let presented = controller?.presentedViewController { controller = presented }
            guard let controller, !controller.isBeingDismissed else { return nil }
            return controller
        }
    }
#endif
