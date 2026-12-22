import UIKit

/// A button that opens the list of options, or a wheel.
final class Picker: UIView, PickerSpec {
    var events = PickerEvents()

    private let held = HeldValue<String?>(nil)
    private var props: PickerProps?
    private var control: any PickerControl = MenuPicker()

    init() {
        super.init(frame: .zero)
        held.show = { [weak self] id in self?.control.select(id) }
        held.isBusy = { [weak self] in self?.control.isMoving ?? false }
        install()
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        nil
    }

    func update(_ props: PickerProps) {
        if (props.display ?? .menu) != (self.props?.display ?? .menu) {
            control.removeFromSuperview()
            control = props.display == .wheel ? WheelPicker() : MenuPicker()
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
            self?.held.report(id)
            self?.events.changed(ControlChoice(id: id))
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
    UIPickerViewDelegate
{
    var chosen: (String) -> Void = { _ in }
    private var options: [ControlOption] = []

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

    func setOptions(_ options: [ControlOption], placeholder _: String) {
        self.options = options
        reloadAllComponents()
    }

    func select(_ id: String?) {
        guard let row = options.firstIndex(where: { $0.id == id }) else { return }
        if row != selectedRow(inComponent: 0) { selectRow(row, inComponent: 0, animated: false) }
    }

    func numberOfComponents(in _: UIPickerView) -> Int { 1 }
    func pickerView(_: UIPickerView, numberOfRowsInComponent _: Int) -> Int { options.count }
    func pickerView(_: UIPickerView, titleForRow row: Int, forComponent _: Int) -> String? {
        options[row].title
    }
    func pickerView(_: UIPickerView, didSelectRow row: Int, inComponent _: Int) {
        if options.indices.contains(row) { chosen(options[row].id) }
    }
}
