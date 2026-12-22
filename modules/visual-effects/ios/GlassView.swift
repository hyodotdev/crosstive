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
            effectView.contentView.backgroundColor = color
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

extension UIColor {
    /// `#RRGGBB` or `#RRGGBBAA`.
    fileprivate convenience init?(hex: String) {
        let digits = hex.dropFirst()
        guard hex.hasPrefix("#"), digits.allSatisfy(\.isHexDigit),
            let value = UInt32(digits, radix: 16)
        else { return nil }
        let rgba: UInt32
        switch digits.count {
        case 6: rgba = value << 8 | 0xff
        case 8: rgba = value
        default: return nil
        }
        let part = { (shift: UInt32) in CGFloat(rgba >> shift & 0xff) / 255 }
        self.init(red: part(24), green: part(16), blue: part(8), alpha: part(0))
    }
}
