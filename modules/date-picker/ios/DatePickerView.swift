import UIKit
import os

/// A `UIDatePicker` in the screen that shows the value its props hold.
final class DatePickerView: UIView, DatePickerViewSpec {
    var events = DatePickerViewEvents()

    private let picker = UIDatePicker()
    private var setup: PickerSetup?
    /// The props the picker was set up for, without those set in place: it is set up again only
    /// when they change, so a new value alone does not stop a wheel the user is spinning.
    private var shown: DatePickerViewProps?
    /// The value the app holds, from the last props.
    private var held = ""
    /// The value `changed` reported that the app has not answered yet.
    private var reported: String?
    /// Shows `held` again unless the app answers the report first.
    private var answer: Task<Void, Never>?

    /// How long the app has to answer `changed` with a new `value`: a JavaScript turn, a React
    /// commit and a hop back to the main thread take well under this.
    private static let answerTime: UInt64 = 250_000_000

    override init(frame: CGRect) {
        super.init(frame: frame)
        picker.addAction(UIAction { [weak self] _ in self?.userChanged() }, for: .valueChanged)
        addSubview(picker)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        nil
    }

    func update(_ props: DatePickerViewProps) {
        picker.isEnabled = props.enabled ?? true
        picker.tintColor = props.accentColor.flatMap(Self.color)
        switch props.appearance {
        case .light: overrideUserInterfaceStyle = .light
        case .dark: overrideUserInterfaceStyle = .dark
        case nil: overrideUserInterfaceStyle = .unspecified
        }

        var key = props
        key.value = ""
        key.enabled = nil
        key.accentColor = nil
        key.appearance = nil
        if key != shown || setup == nil {
            do {
                setup = try PickerSetup(
                    mode: props.mode, value: props.value, minimum: props.minimum,
                    maximum: props.maximum, locale: props.locale, hour24: props.hour24,
                    minuteInterval: props.minuteInterval)
            } catch {
                Self.log.error("DatePickerView: \(String(describing: error), privacy: .public)")
                return
            }
            shown = key
            picker.preferredDatePickerStyle =
                switch props.display ?? .wheels {
                case .wheels: .wheels
                case .inline: .inline
                case .compact: .compact
                }
            setup?.configure(picker)
            setNeedsLayout()
        }
        held = props.value
        if let reported {
            // Props sent before the app saw the report wait for the answer.
            guard props.value == reported else { return }
            self.reported = nil
            answer?.cancel()
            return
        }
        showHeld()
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        guard picker.datePickerStyle == .compact else {
            picker.frame = bounds
            return
        }
        // A compact picker is a label: it keeps its size at the leading edge.
        let size = picker.intrinsicContentSize
        let width = min(size.width, bounds.width)
        let leading = effectiveUserInterfaceLayoutDirection == .leftToRight
        picker.frame = CGRect(
            x: leading ? 0 : bounds.width - width, y: (bounds.height - size.height) / 2,
            width: width, height: size.height)
    }

    private func userChanged() {
        guard let setup else { return }
        let value = setup.text(picker.date)
        reported = value
        events.changed(DateChange(value: value))
        waitForAnswer()
    }

    /// Shows `held` again if the app does not take the reported value in time.
    private func waitForAnswer() {
        answer?.cancel()
        answer = Task { [weak self] in
            try? await Task.sleep(nanoseconds: Self.answerTime)
            guard !Task.isCancelled, let self else { return }
            reported = nil
            showHeld()
        }
    }

    /// Moves the picker to the value the app holds, once no wheel is turning.
    private func showHeld() {
        guard let setup, held != setup.text(picker.date) else { return }
        guard !turning else { return waitForAnswer() }
        guard let date = setup.date(held) else {
            Self.log.error(
                "DatePickerView: `value` \"\(self.held, privacy: .public)\" is not valid")
            return
        }
        picker.setDate(date, animated: false)
    }

    /// Whether the user holds or flicks a wheel or a month page: setting a date then would fight it.
    private var turning: Bool {
        var views: [UIView] = [picker]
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

    private static let log = Logger(
        subsystem: "io.github.hyodotdev.crosstive", category: "DatePicker")

    /// `#RRGGBB` as a color, or `nil` for anything else.
    private static func color(_ hex: String) -> UIColor? {
        let digits = hex.dropFirst()
        guard hex.first == "#", digits.count == 6, digits.allSatisfy(\.isHexDigit),
            let rgb = UInt32(digits, radix: 16)
        else {
            return nil
        }
        return UIColor(
            red: CGFloat(rgb >> 16 & 0xFF) / 255, green: CGFloat(rgb >> 8 & 0xFF) / 255,
            blue: CGFloat(rgb & 0xFF) / 255, alpha: 1)
    }
}
