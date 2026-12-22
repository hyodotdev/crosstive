import CrosstiveRuntime
import UIKit

/// The system's segmented control.
final class SegmentedControl: UISegmentedControl, SegmentedControlSpec {
    var events = SegmentedControlEvents()

    private let held = HeldValue<String?>(nil)
    private var options: [ControlOption] = []

    init() {
        super.init(frame: .zero)
        held.show = { [weak self] id in
            guard let self else { return }
            selectedSegmentIndex = options.firstIndex { $0.id == id } ?? Self.noSegment
        }
        held.isBusy = { [weak self] in self?.isTracking ?? false }
        addAction(UIAction { [weak self] _ in self?.changed() }, for: .valueChanged)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        nil
    }

    func update(_ props: SegmentedControlProps) {
        if props.options != options {
            options = props.options
            removeAllSegments()
            for (index, option) in options.enumerated() {
                insertSegment(withTitle: option.title, at: index, animated: false)
            }
        }
        let color = props.color.flatMap(UIColor.init(hex:))
        selectedSegmentTintColor = color
        setTitleTextAttributes(
            color.map { [.foregroundColor: $0.readableText] }, for: .selected)
        isEnabled = props.enabled ?? true
        held.take(props.selected)
    }

    private func changed() {
        guard options.indices.contains(selectedSegmentIndex) else { return }
        let id = options[selectedSegmentIndex].id
        held.report(id)
        events.changed(ControlChoice(id: id))
    }
}

extension UIColor {
    /// Black or white, whichever is easier to read on this color.
    fileprivate var readableText: UIColor {
        var (red, green, blue): (CGFloat, CGFloat, CGFloat) = (0, 0, 0)
        getRed(&red, green: &green, blue: &blue, alpha: nil)
        return 0.299 * red + 0.587 * green + 0.114 * blue > 0.6 ? .black : .white
    }
}
