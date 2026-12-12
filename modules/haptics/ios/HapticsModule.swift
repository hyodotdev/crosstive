import UIKit

/// The Swift implementation of the Haptics module.
final class HapticsModule: HapticsSpec {
    init() {}

    func impact(style: ImpactStyle) {
        Task { @MainActor in
            UIImpactFeedbackGenerator(style: style.system).impactOccurred()
        }
    }

    func selection() {
        Task { @MainActor in
            UISelectionFeedbackGenerator().selectionChanged()
        }
    }

    func notification(outcome: Outcome) {
        Task { @MainActor in
            UINotificationFeedbackGenerator().notificationOccurred(outcome.system)
        }
    }
}

extension ImpactStyle {
    fileprivate var system: UIImpactFeedbackGenerator.FeedbackStyle {
        switch self {
        case .light: .light
        case .medium: .medium
        case .heavy: .heavy
        case .soft: .soft
        case .rigid: .rigid
        }
    }
}

extension Outcome {
    fileprivate var system: UINotificationFeedbackGenerator.FeedbackType {
        switch self {
        case .success: .success
        case .warning: .warning
        case .error: .error
        }
    }
}
