#if os(iOS) || os(tvOS)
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

        /// `top`, once a question of the system or a screen that closes is gone: the app is not
        /// active until a moment after the user's answer. `nil` when it takes over two seconds.
        @MainActor public static func ready() async -> UIViewController? {
            for _ in 0..<40 where top == nil {
                try? await Task.sleep(nanoseconds: 50_000_000)
            }
            return top
        }
    }
#endif
