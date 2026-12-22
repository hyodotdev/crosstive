import UIKit

/// The Swift implementation of the SystemUi module.
final class SystemUiModule: SystemUiSpec {
    /// The launch screen over the app, from `keepLaunchScreen` to `hideLaunchScreen`.
    @MainActor private static var launchScreen: UIView?

    init() {}

    func setBackgroundColor(color: String) throws(SystemUiError) {
        let digits = color.dropFirst()
        guard color.hasPrefix("#"), digits.count == 6, digits.allSatisfy(\.isHexDigit),
            let rgb = UInt32(digits, radix: 16)
        else { throw .invalidColor }
        Task { @MainActor in
            let background = UIColor(
                red: CGFloat(rgb >> 16 & 0xFF) / 255,
                green: CGFloat(rgb >> 8 & 0xFF) / 255,
                blue: CGFloat(rgb & 0xFF) / 255,
                alpha: 1
            )
            for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
                for window in scene.windows where window.windowLevel == .normal {
                    window.backgroundColor = background
                    window.rootViewController?.view.backgroundColor = background
                }
            }
        }
    }

    // The main queue runs both before the first render that JavaScript asks for later.
    func keepLaunchScreen() {
        DispatchQueue.main.async {
            guard Self.launchScreen == nil,
                let name = Bundle.main.object(forInfoDictionaryKey: "UILaunchStoryboardName"),
                let picture = UIStoryboard(name: "\(name)", bundle: nil)
                    .instantiateInitialViewController()?.view,
                let window = UIApplication.shared.connectedScenes
                    .compactMap({ ($0 as? UIWindowScene)?.windows.first }).first
            else { return }
            picture.frame = window.bounds
            picture.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            window.addSubview(picture)
            Self.launchScreen = picture
        }
    }

    func hideLaunchScreen() {
        DispatchQueue.main.async {
            Self.launchScreen?.removeFromSuperview()
            Self.launchScreen = nil
        }
    }

    /// The next JavaScript asks again if it wants to.
    func javaScriptStopped() { hideLaunchScreen() }
}
