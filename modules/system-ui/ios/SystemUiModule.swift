import UIKit

/// The Swift implementation of the SystemUi module.
final class SystemUiModule: SystemUiSpec {
    /// The launch screen over the app, from `keepLaunchScreen` to `hideLaunchScreen`.
    @MainActor private static var launchScreen: UIView?

    /// What JavaScript that ran without a window asked for, such as after a push.
    @MainActor private static var background: UIColor?
    @MainActor private static var keepsNextLaunchScreen = false

    init() {
        NotificationCenter.default.addObserver(
            forName: UIWindow.didBecomeKeyNotification, object: nil, queue: .main
        ) { _ in
            MainActor.assumeIsolated {
                Self.paint()
                guard Self.keepsNextLaunchScreen else { return }
                Self.showLaunchScreen()
                // The window may put the app's own view in after it.
                DispatchQueue.main.async {
                    if let picture = Self.launchScreen {
                        picture.superview?.bringSubviewToFront(picture)
                    }
                }
            }
        }
    }

    func setBackgroundColor(color: String) throws(SystemUiError) {
        let digits = color.dropFirst()
        guard color.hasPrefix("#"), digits.count == 6, digits.allSatisfy(\.isHexDigit),
            let rgb = UInt32(digits, radix: 16)
        else { throw .invalidInput(message: "`\(color)` is not `#RRGGBB`.") }
        Task { @MainActor in
            Self.background = UIColor(
                red: CGFloat(rgb >> 16 & 0xFF) / 255,
                green: CGFloat(rgb >> 8 & 0xFF) / 255,
                blue: CGFloat(rgb & 0xFF) / 255,
                alpha: 1
            )
            Self.paint()
        }
    }

    @MainActor private static func paint() {
        guard let background else { return }
        for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
            for window in scene.windows where window.windowLevel == .normal {
                window.backgroundColor = background
                window.rootViewController?.view.backgroundColor = background
            }
        }
    }

    // The main queue runs both before the first render that JavaScript asks for later.
    func keepLaunchScreen() {
        DispatchQueue.main.async { Self.showLaunchScreen() }
    }

    @MainActor private static func showLaunchScreen() {
        let window = UIApplication.shared.connectedScenes
            .compactMap { ($0 as? UIWindowScene)?.windows.first }.first
        keepsNextLaunchScreen = window == nil
        guard launchScreen == nil, let window,
            let name = Bundle.main.object(forInfoDictionaryKey: "UILaunchStoryboardName"),
            let picture = UIStoryboard(name: "\(name)", bundle: nil)
                .instantiateInitialViewController()?.view
        else { return }
        picture.frame = window.bounds
        picture.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        window.addSubview(picture)
        launchScreen = picture
    }

    func hideLaunchScreen() {
        DispatchQueue.main.async {
            Self.launchScreen?.removeFromSuperview()
            Self.launchScreen = nil
            Self.keepsNextLaunchScreen = false
        }
    }

    /// The next JavaScript asks again if it wants to.
    func javaScriptStopped() {
        hideLaunchScreen()
        DispatchQueue.main.async { Self.background = nil }
    }
}
