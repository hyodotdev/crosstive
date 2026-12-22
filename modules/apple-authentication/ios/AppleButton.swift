import AuthenticationServices

/// An `ASAuthorizationAppleIDButton` that shows its props.
final class AppleButton: UIView, AppleButtonSpec {
    var events = AppleButtonEvents()

    private var props: AppleButtonProps?
    private var button: ASAuthorizationAppleIDButton?
    /// What `button` was made for. Apple's button takes its type and style only when it is made, and
    /// only a new one has the standard corners again.
    private var made: Made?

    private struct Made: Equatable {
        let type: ASAuthorizationAppleIDButton.ButtonType
        let style: ASAuthorizationAppleIDButton.Style
        let hasRadius: Bool
    }

    override init(frame: CGRect) {
        super.init(frame: frame)
        if #available(iOS 17, tvOS 17, *) {
            registerForTraitChanges([UITraitUserInterfaceStyle.self]) {
                (view: AppleButton, _: UITraitCollection) in
                view.show()
            }
        }
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        nil
    }

    func update(_ props: AppleButtonProps) {
        self.props = props
        show()
    }

    override func traitCollectionDidChange(_ previous: UITraitCollection?) {
        super.traitCollectionDidChange(previous)
        if #unavailable(iOS 17, tvOS 17) { show() }
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        button?.frame = bounds
    }

    private func show() {
        guard let props else { return }
        let type: ASAuthorizationAppleIDButton.ButtonType =
            switch props.title ?? .signIn {
            case .signIn: .signIn
            case .`continue`: .continue
            case .signUp: .signUp
            }
        let style: ASAuthorizationAppleIDButton.Style =
            switch props.color {
            case .black: .black
            case .white: .white
            case .whiteOutline: .whiteOutline
            case nil: traitCollection.userInterfaceStyle == .dark ? .white : .black
            }
        let wanted = Made(type: type, style: style, hasRadius: props.cornerRadius != nil)
        if made != wanted {
            button?.removeFromSuperview()
            let button = ASAuthorizationAppleIDButton(type: type, style: style)
            #if os(tvOS)
                let press = UIControl.Event.primaryActionTriggered
            #else
                let press = UIControl.Event.touchUpInside
            #endif
            button.addAction(UIAction { [weak self] _ in self?.events.pressed() }, for: press)
            button.frame = bounds
            addSubview(button)
            self.button = button
            made = wanted
        }
        #if !os(tvOS)
            if let radius = props.cornerRadius {
                button?.cornerRadius = radius
            }
        #endif
    }
}
