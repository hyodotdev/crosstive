import UIKit

/// The Swift implementation of the SystemUi module.
final class SystemUiModule: SystemUiSpec {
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
}
