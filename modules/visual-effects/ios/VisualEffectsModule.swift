import UIKit

/// The Swift implementation of the VisualEffects module, on iOS and tvOS.
final class VisualEffectsModule: VisualEffectsSpec {
    init() {}

    func glassAvailable() -> Bool {
        if #available(iOS 26.0, tvOS 26.0, *) { true } else { false }
    }

    func blurAvailable() -> Bool { true }
}
