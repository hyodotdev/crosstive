import PassKit
import UIKit

/// Apple's own Apple Pay button.
final class PayButton: UIView, PayButtonSpec {
    var events = PayButtonEvents()
    private var props: PayButtonProps?
    private var button: PKPaymentButton?
    /// Apple's button takes these only when it is made.
    private var made: (title: PayButtonTitle, style: PKPaymentButtonStyle)?

    override init(frame: CGRect) { super.init(frame: frame) }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    func update(_ props: PayButtonProps) {
        self.props = props
        show()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        button?.frame = bounds
    }

    private func show() {
        guard let props else { return }
        let title = props.title ?? .plain
        let style: PKPaymentButtonStyle =
            switch props.color {
            case .black: .black
            case .white: .white
            case nil: .automatic
            }
        if made?.title != title || made?.style != style
            || (button?.cornerRadius ?? 0) != (props.cornerRadius ?? 4)
        {
            button?.removeFromSuperview()
            let button = PKPaymentButton(
                paymentButtonType: Self.type(title), paymentButtonStyle: style)
            button.cornerRadius = props.cornerRadius ?? 4
            button.addAction(
                UIAction { [weak self] _ in self?.events.pressed() }, for: .touchUpInside)
            button.frame = bounds
            addSubview(button)
            self.button = button
            made = (title, style)
        }
    }

    private static func type(_ title: PayButtonTitle) -> PKPaymentButtonType {
        switch title {
        case .plain: .plain
        case .buy: .buy
        case .book: .book
        case .checkout: .checkout
        case .donate: .donate
        case .order: .order
        // "Continue with" is what Apple has for it from iOS 15 on.
        case .pay: .continue
        case .subscribe: .subscribe
        }
    }
}
