import CrosstiveRuntime
import UIKit

/// The system's slider.
final class Slider: UISlider, SliderSpec {
    var events = SliderEvents()

    private let held = HeldValue(0.0)
    private var step = 0.0
    /// The last value the app heard of, so a step is reported once.
    private var last = 0.0

    override init(frame: CGRect) {
        super.init(frame: frame)
        held.show = { [weak self] in self?.show($0) }
        held.isBusy = { [weak self] in self?.isTracking ?? false }
        addAction(UIAction { [weak self] _ in self?.moved() }, for: .valueChanged)
        addAction(
            UIAction { [weak self] _ in self?.finished() },
            for: [.touchUpInside, .touchUpOutside, .touchCancel])
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        nil
    }

    func update(_ props: SliderProps) {
        minimumValue = Float(props.minimum ?? 0)
        maximumValue = Float(props.maximum ?? 1)
        step = props.step ?? 0
        minimumTrackTintColor = props.color.flatMap(UIColor.init(hex:))
        isEnabled = props.enabled ?? true
        accessibilityLabel = props.label
        held.take(props.value)
    }

    private func show(_ value: Double) {
        last = limited(value)
        self.value = Float(last)
    }

    /// `value`, moved into the range as the system moves the thumb.
    private func limited(_ value: Double) -> Double {
        let shown = min(max(Float(value), minimumValue), maximumValue)
        return shown == Float(value) ? value : Double(shown)
    }

    /// The value under the thumb, moved to the nearest step.
    private var chosen: Double {
        guard step > 0 else { return Double(value) }
        let start = Double(minimumValue)
        let steps = ((Double(value) - start) / step).rounded()
        return min(start + steps * step, Double(maximumValue))
    }

    private func moved() {
        let value = chosen
        if step > 0 { self.value = Float(value) }
        guard value != last else { return }
        last = value
        held.report(value)
        events.changed(SliderValue(value: value))
        // A screen reader moves it without a touch.
        if !isTracking { events.finished(SliderValue(value: value)) }
    }

    override func accessibilityIncrement() { nudge(1) }
    override func accessibilityDecrement() { nudge(-1) }

    /// Moves by a tenth of the range, as the system does, or by `step` when that is more.
    private func nudge(_ direction: Double) {
        guard isEnabled else { return }
        value = Float(last + direction * max(step, Double(maximumValue - minimumValue) / 10))
        moved()
    }

    private func finished() {
        // The range may have changed under the finger.
        last = limited(last)
        events.finished(SliderValue(value: last))
    }
}
