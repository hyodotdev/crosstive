import PassKit
import UIKit

/// Apple's own "Add to Apple Wallet" button.
final class AddPassButton: UIView, AddPassButtonSpec {
    var events = AddPassButtonEvents()
    private let button = PKAddPassButton(addPassButtonStyle: .black)

    override init(frame: CGRect) {
        super.init(frame: frame)
        button.addAction(UIAction { [weak self] _ in self?.events.pressed() }, for: .touchUpInside)
        addSubview(button)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    func update(_ props: AddPassButtonProps) {
        button.addPassButtonStyle = props.outlined == true ? .blackOutline : .black
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        button.frame = bounds
    }
}
