import UIKit

/// An invisible button that opens the system's menu.
final class MenuArea: UIButton, MenuAreaSpec {
    var events = MenuAreaEvents()

    init() {
        super.init(frame: .zero)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        nil
    }

    func update(_ props: MenuAreaProps) {
        showsMenuAsPrimaryAction = props.longPress != true
        accessibilityLabel = props.label
        menu = UIMenu(
            title: props.title ?? "",
            children: props.items.map { item in
                var attributes: UIMenuElement.Attributes = []
                if item.destructiveIOS == true { attributes.insert(.destructive) }
                if item.enabled == false { attributes.insert(.disabled) }
                return UIAction(
                    title: item.title, image: item.iconIOS.flatMap(UIImage.init(systemName:)),
                    attributes: attributes, state: item.checked == true ? .on : .off
                ) { [weak self] _ in self?.events.chosen(ControlChoice(id: item.id)) }
            })
    }
}
