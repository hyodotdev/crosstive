import CrosstiveRuntime
import Symbols
import UIKit

/// Draws one SF Symbol.
final class SymbolView: UIImageView, SymbolViewSpec {
    var events = SymbolViewEvents()

    private var shown: SymbolAnimation?

    init() {
        super.init(frame: .zero)
        contentMode = .center
        isAccessibilityElement = false
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        nil
    }

    func update(_ props: SymbolViewProps) {
        let colors = (props.colors ?? []).prefix(3).compactMap(UIColor.init(hex:))
        let color = colors.first ?? .label
        var look = UIImage.SymbolConfiguration(
            pointSize: CGFloat(props.size ?? 24), weight: (props.weight ?? .regular).uiWeight)
        switch props.rendering ?? .monochrome {
        case .monochrome:
            if #available(iOS 16, tvOS 16, *) {
                look = look.applying(UIImage.SymbolConfiguration.preferringMonochrome())
            }
        case .hierarchical:
            look = look.applying(UIImage.SymbolConfiguration(hierarchicalColor: color))
        case .palette:
            let palette = colors.isEmpty ? [color] : colors
            look = look.applying(UIImage.SymbolConfiguration(paletteColors: palette))
        case .multicolor:
            look = look.applying(UIImage.SymbolConfiguration.preferringMulticolor())
        }
        tintColor = color
        if #available(iOS 16, tvOS 16, *), let level = props.level {
            image = UIImage(
                systemName: props.name, variableValue: Double(level), configuration: look)
        } else {
            image = UIImage(systemName: props.name, withConfiguration: look)
        }
        animate(props.animation)
    }

    private func animate(_ animation: SymbolAnimation?) {
        guard #available(iOS 17, tvOS 17, *), animation != shown else { return }
        shown = animation
        removeAllSymbolEffects(options: .default, animated: true)
        switch animation {
        case nil: break
        case .pulse: addSymbolEffect(.pulse, options: .repeating)
        case .variableColor: addSymbolEffect(.variableColor.iterative, options: .repeating)
        case .breathe:
            if #available(iOS 18, tvOS 18, *) { addSymbolEffect(.breathe, options: .repeating) }
        case .rotate:
            if #available(iOS 18, tvOS 18, *) { addSymbolEffect(.rotate, options: .repeating) }
        case .wiggle:
            if #available(iOS 18, tvOS 18, *) {
                addSymbolEffect(.wiggle, options: .repeat(.periodic(delay: 1)))
            }
        case .bounce:
            if #available(iOS 18, tvOS 18, *) {
                addSymbolEffect(.bounce, options: .repeat(.periodic(delay: 1)))
            }
        }
    }
}

extension SymbolWeight {
    fileprivate var uiWeight: UIImage.SymbolWeight {
        switch self {
        case .ultraLight: .ultraLight
        case .thin: .thin
        case .light: .light
        case .regular: .regular
        case .medium: .medium
        case .semibold: .semibold
        case .bold: .bold
        case .heavy: .heavy
        case .black: .black
        }
    }
}
