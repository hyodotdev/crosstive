import CrosstiveRuntime
import UIKit

/// A colored box with a label, drawn with UIKit.
public final class Swatch: UIView, SwatchSpec {
    public var events = SwatchEvents()

    private var props: SwatchProps?
    private let label = UILabel()
    private let note = UILabel()

    public override init(frame: CGRect) {
        super.init(frame: frame)
        clipsToBounds = true
        label.textAlignment = .center
        label.textColor = .white
        label.font = .boldSystemFont(ofSize: 17)
        note.textAlignment = .center
        note.textColor = .white
        note.font = .systemFont(ofSize: 12)
        addSubview(label)
        addSubview(note)
        addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(press)))
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        fatalError("Swatch is created in code")
    }

    public func update(_ props: SwatchProps) {
        self.props = props
        label.text = props.label
        note.text = props.note
        layer.cornerRadius = props.cornerRadius
        backgroundColor = props.tone == .warm ? .systemOrange : .systemBlue
        setNeedsLayout()
    }

    public func flash(times: UInt32) {
        events.started()
        blink(times) { [weak self] in
            guard let self, let props = self.props else { return }
            self.events.flashed(
                SwatchReport(
                    props: props, times: times,
                    width: Double(self.bounds.width), height: Double(self.bounds.height)))
        }
    }

    public override func layoutSubviews() {
        super.layoutSubviews()
        let half = bounds.height / 2
        let hasNote = note.text != nil
        label.frame = CGRect(
            x: 0, y: hasNote ? half - 22 : half - 11, width: bounds.width, height: 22)
        note.frame = CGRect(x: 0, y: half + 2, width: bounds.width, height: 16)
    }

    /// Fades out and in `left` times, then calls `done`.
    private func blink(_ left: UInt32, _ done: @escaping () -> Void) {
        guard left > 0 else { return done() }
        fade(to: 0.3) {
            self.fade(to: 1) { self.blink(left - 1, done) }
        }
    }

    private func fade(to alpha: CGFloat, then: @escaping () -> Void) {
        UIView.animate(
            withDuration: 0.04, animations: { self.alpha = alpha }, completion: { _ in then() })
    }

    @objc private func press() {
        events.pressed(SwatchPress(label: props?.label ?? ""))
    }
}
