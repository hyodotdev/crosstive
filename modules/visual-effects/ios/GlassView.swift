import CrosstiveRuntime
import UIKit

/// Draws the system's Liquid Glass, and a blur where the system has none.
final class GlassView: UIView, GlassViewSpec {
    var events = GlassViewEvents()

    private let effectView = UIVisualEffectView(effect: nil)

    override init(frame: CGRect) {
        super.init(frame: frame)
        effectView.frame = bounds
        effectView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        addSubview(effectView)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        nil
    }

    func update(_ props: GlassViewProps) {
        overrideUserInterfaceStyle = props.tint.interfaceStyle
        let color = props.color.flatMap(UIColor.init(hex:))
        if #available(iOS 26.0, tvOS 26.0, *) {
            let glass = UIGlassEffect(style: props.variant == .clear ? .clear : .regular)
            glass.tintColor = color
            glass.isInteractive = props.interactive ?? false
            effectView.effect = glass
        } else {
            #if os(tvOS)
                effectView.effect = UIBlurEffect(style: .regular)
            #else
                effectView.effect = UIBlurEffect(
                    style: props.variant == .clear ? .systemUltraThinMaterial : .systemThinMaterial)
            #endif
            // Lets the blur through, as on Android and the web.
            effectView.contentView.backgroundColor = color.map {
                $0.withAlphaComponent($0.cgColor.alpha * 0.7)
            }
        }
        setNeedsLayout()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        guard #available(iOS 26.0, tvOS 26.0, *) else { return }
        // Glass bends light at its edge, so it needs the corners React Native clips to.
        var ancestor = superview
        var radius: CGFloat = 0
        for _ in 0..<3 where radius == 0 {
            radius = ancestor?.layer.cornerRadius ?? 0
            ancestor = ancestor?.superview
        }
        effectView.cornerConfiguration = .corners(radius: .fixed(radius))
    }
}
