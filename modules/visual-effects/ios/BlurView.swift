import UIKit

/// Blurs what lies behind it with the system's effect.
final class BlurView: UIView, BlurViewSpec {
    var events = BlurViewEvents()

    private let effectView = UIVisualEffectView(effect: nil)
    /// Holds the effect partway, which is how it has a strength.
    private var animator: UIViewPropertyAnimator?
    private var props: BlurViewProps?

    override init(frame: CGRect) {
        super.init(frame: frame)
        effectView.frame = bounds
        effectView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        addSubview(effectView)
        // The system finishes a paused animation while the app is in the background.
        NotificationCenter.default.addObserver(
            self, selector: #selector(apply), name: UIApplication.willEnterForegroundNotification,
            object: nil)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        nil
    }

    func update(_ props: BlurViewProps) {
        self.props = props
        apply()
    }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        apply()
    }

    override func removeFromSuperview() {
        stop()
        super.removeFromSuperview()
    }

    @objc private func apply() {
        stop()
        guard window != nil, let props else { return }
        overrideUserInterfaceStyle = props.tint.interfaceStyle
        let animator = UIViewPropertyAnimator(duration: 1, curve: .linear) { [effectView] in
            #if os(tvOS)
                effectView.effect = UIBlurEffect(style: .regular)
            #else
                effectView.effect = UIBlurEffect(style: .systemMaterial)
            #endif
        }
        animator.pausesOnCompletion = true
        animator.fractionComplete = CGFloat(min(max(props.intensity ?? 0.5, 0), 1))
        self.animator = animator
    }

    /// An animator must be stopped before it goes away.
    private func stop() {
        animator?.stopAnimation(true)
        animator = nil
        effectView.effect = nil
    }
}

extension EffectTint? {
    var interfaceStyle: UIUserInterfaceStyle {
        switch self {
        case .light: .light
        case .dark: .dark
        case .system, nil: .unspecified
        }
    }
}
