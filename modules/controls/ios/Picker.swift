import UIKit

/// A button that opens the list of options, or a wheel.
final class Picker: UIView, PickerSpec {
    var events = PickerEvents()

    private let held = HeldValue<String?>(nil)
    private var shown: String?
    private var props: PickerProps?
    private var control: any PickerControl = MenuPicker()

    init() {
        super.init(frame: .zero)
        held.show = { [weak self] id in
            self?.shown = id
            self?.control.select(id)
        }
        held.isBusy = { [weak self] in self?.control.isMoving ?? false }
        install()
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        nil
    }

    func update(_ props: PickerProps) {
        if (props.displayIOS ?? .menu) != (self.props?.displayIOS ?? .menu) {
            control.removeFromSuperview()
            control = props.displayIOS == .wheel ? WheelPicker() : MenuPicker()
            install()
            self.props = nil
        }
        if props.options != self.props?.options || props.placeholder != self.props?.placeholder {
            control.setOptions(props.options, placeholder: props.placeholder ?? "")
        }
        self.props = props
        control.isUserInteractionEnabled = props.enabled ?? true
        control.alpha = props.enabled ?? true ? 1 : 0.4
        control.accessibilityLabel = props.label
        held.take(props.selected)
    }

    private func install() {
        control.frame = bounds
        control.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        control.chosen = { [weak self] id in
            // iOS tells also when the user chose the same option again.
            guard let self, id != shown else { return }
            shown = id
            held.report(id)
            events.changed(ControlChoice(id: id))
        }
        addSubview(control)
    }
}

/// One way to draw a `Picker`.
@MainActor
private protocol PickerControl: UIView {
    var chosen: (String) -> Void { get set }
    /// Whether the user moves it now.
    var isMoving: Bool { get }
    func setOptions(_ options: [ControlOption], placeholder: String)
    func select(_ id: String?)
}

private final class MenuPicker: UIButton, PickerControl {
    var chosen: (String) -> Void = { _ in }
    let isMoving = false
    private var options: [ControlOption] = []
    private var placeholder = ""

    init() {
        super.init(frame: .zero)
        var look = UIButton.Configuration.gray()
        look.titleLineBreakMode = .byTruncatingTail
        if #available(iOS 16, *) { look.indicator = .popup }
        configuration = look
        showsMenuAsPrimaryAction = true
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        nil
    }

    func setOptions(_ options: [ControlOption], placeholder: String) {
        self.options = options
        self.placeholder = placeholder
    }

    func select(_ id: String?) {
        let title = options.first { $0.id == id }?.title
        configuration?.title = title ?? placeholder
        accessibilityValue = title
        menu = UIMenu(
            children: options.map { option in
                UIAction(title: option.title, state: option.id == id ? .on : .off) {
                    [weak self] _ in
                    self?.select(option.id)
                    self?.chosen(option.id)
                }
            })
    }
}

private final class WheelPicker: UIPickerView, PickerControl, UIPickerViewDataSource,
    UIPickerViewAccessibilityDelegate
{
    var chosen: (String) -> Void = { _ in }
    private var options: [ControlOption] = []
    private var placeholder = ""
    /// Whether nothing is chosen. The first row then holds the placeholder, because a wheel always
    /// stands on a row.
    private var isOpen = false

    init() {
        super.init(frame: .zero)
        dataSource = self
        delegate = self
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        nil
    }

    /// The wheel is made of scroll views, which tell whether it turns.
    var isMoving: Bool {
        var views: [UIView] = [self]
        while let view = views.popLast() {
            if let scroll = view as? UIScrollView,
                scroll.isTracking || scroll.isDragging || scroll.isDecelerating
            {
                return true
            }
            views += view.subviews
        }
        return false
    }

    func setOptions(_ options: [ControlOption], placeholder: String) {
        self.options = options
        self.placeholder = placeholder
        reloadAllComponents()
    }

    func select(_ id: String?) {
        let index = options.firstIndex { $0.id == id }
        if isOpen != (index == nil) {
            isOpen = index == nil
            reloadAllComponents()
        }
        let row = index ?? 0
        if row != selectedRow(inComponent: 0) { selectRow(row, inComponent: 0, animated: false) }
    }

    /// The option in `row`, or `nil` for the placeholder.
    private func option(_ row: Int) -> ControlOption? {
        let index = isOpen ? row - 1 : row
        return options.indices.contains(index) ? options[index] : nil
    }

    func numberOfComponents(in _: UIPickerView) -> Int { 1 }
    func pickerView(_: UIPickerView, numberOfRowsInComponent _: Int) -> Int {
        options.count + (isOpen ? 1 : 0)
    }
    func pickerView(_: UIPickerView, titleForRow row: Int, forComponent _: Int) -> String? {
        option(row)?.title ?? placeholder
    }
    func pickerView(_: UIPickerView, didSelectRow row: Int, inComponent _: Int) {
        if let option = option(row) { chosen(option.id) }
    }
    func pickerView(_: UIPickerView, accessibilityLabelForComponent _: Int) -> String? {
        accessibilityLabel
    }
}
