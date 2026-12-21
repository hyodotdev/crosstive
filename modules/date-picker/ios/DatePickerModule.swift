import UIKit

/// The Swift implementation of the DatePicker module.
final class DatePickerModule: DatePickerSpec {
    init() {}

    func pick(options: PickOptions) async throws(DatePickerError) -> String? {
        let setup = try PickerSetup(
            mode: options.mode, value: options.value, minimum: options.minimum,
            maximum: options.maximum, locale: options.locale, hour24: options.hour24,
            minuteInterval: options.minuteInterval)
        guard let date = try await PickSheet.show(setup, options) else { return nil }
        return setup.text(date)
    }

    func javaScriptStopped() {
        Task { @MainActor in PickSheet.open?.dismiss(animated: false) }
    }
}

/// Wheels under a bar with cancel and confirm. A sheet on iPhone, a popover in the middle of
/// the screen on iPad.
@MainActor
private final class PickSheet: UIViewController {
    /// The sheet on screen; `pick` fails with `busy` while there is one.
    static var open: PickSheet?

    private let setup: PickerSetup
    private let options: PickOptions
    private let picker = UIDatePicker()
    private let bar = UINavigationBar()
    /// What confirm chose; the sheet resolves with it once it is gone.
    private var chosen: Date?
    private var continuation: CheckedContinuation<Date?, Never>?

    static func show(_ setup: PickerSetup, _ options: PickOptions) async throws(DatePickerError)
        -> Date?
    {
        guard open == nil, let host = presenter() else { throw .busy }
        let sheet = PickSheet(setup, options)
        sheet.loadViewIfNeeded()
        sheet.place(over: host.view)
        open = sheet
        defer { open = nil }
        var refused = false
        let chosen = await withCheckedContinuation { continuation in
            sheet.continuation = continuation
            host.present(sheet, animated: true)
            // UIKit refuses to present over a controller that is presenting, and calls nothing.
            if host.presentedViewController !== sheet {
                refused = true
                sheet.finish()
            }
        }
        if refused { throw .busy }
        return chosen
    }

    /// The top of what the app shows, when it is in the foreground.
    private static func presenter() -> UIViewController? {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        let window = scenes.first { $0.activationState == .foregroundActive }?.keyWindow
        var controller = window?.rootViewController
        while let presented = controller?.presentedViewController { controller = presented }
        guard let controller, !controller.isBeingDismissed else { return nil }
        return controller
    }

    private init(_ setup: PickerSetup, _ options: PickOptions) {
        self.setup = setup
        self.options = options
        super.init(nibName: nil, bundle: nil)
        modalPresentationStyle = .popover
        switch options.appearance {
        case .light: overrideUserInterfaceStyle = .light
        case .dark: overrideUserInterfaceStyle = .dark
        case nil: break
        }
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) {
        nil
    }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        picker.preferredDatePickerStyle = .wheels
        setup.configure(picker)
        picker.date = setup.value

        let item = UINavigationItem(title: options.title ?? "")
        item.leftBarButtonItem = button(.cancel, options.cancelText) { $0.dismiss(animated: true) }
        item.rightBarButtonItem = button(.done, options.confirmText) {
            $0.chosen = $0.picker.date
            $0.dismiss(animated: true)
        }
        bar.items = [item]

        for part in [bar, picker] as [UIView] {
            part.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(part)
        }
        NSLayoutConstraint.activate([
            bar.topAnchor.constraint(equalTo: view.topAnchor),
            bar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            bar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            picker.topAnchor.constraint(equalTo: bar.bottomAnchor),
            picker.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            picker.widthAnchor.constraint(lessThanOrEqualTo: view.widthAnchor),
        ])
        preferredContentSize = CGSize(
            width: picker.intrinsicContentSize.width,
            height: bar.intrinsicContentSize.height + picker.intrinsicContentSize.height)
    }

    /// Anchors the popover in the middle of `host`, and sizes the sheet it becomes on iPhone to
    /// its content.
    private func place(over host: UIView) {
        guard let popover = popoverPresentationController else { return }
        let height = preferredContentSize.height
        popover.sourceView = host
        popover.sourceRect = CGRect(x: host.bounds.midX, y: host.bounds.midY, width: 0, height: 0)
        popover.permittedArrowDirections = []
        let sheet = popover.adaptiveSheetPresentationController
        if #available(iOS 16, *) {
            sheet.detents = [.custom { _ in height }]
        } else {
            sheet.detents = [.medium()]
        }
    }

    /// A bar button with the system's title for `item`, or `title` when the app gives one.
    private func button(
        _ item: UIBarButtonItem.SystemItem, _ title: String?,
        _ run: @escaping @MainActor (PickSheet) -> Void
    ) -> UIBarButtonItem {
        let action = UIAction { [weak self] _ in
            guard let self else { return }
            run(self)
        }
        guard let title else { return UIBarButtonItem(systemItem: item, primaryAction: action) }
        action.title = title
        let button = UIBarButtonItem(primaryAction: action)
        if item == .done {
            if #available(iOS 26, *) {
                button.style = .prominent
            } else {
                button.style = .done
            }
        }
        return button
    }

    // Every way the sheet closes ends here: the buttons, a swipe down, a tap outside the popover,
    // a reload of the JavaScript, and the app dismissing a controller under the sheet.
    override func viewDidDisappear(_ animated: Bool) {
        super.viewDidDisappear(animated)
        guard !isBeingDismissed else { return finish() }
        // Taken away with a controller under it, the sheet need not be `isBeingDismissed`; covered
        // by a full-screen controller, it is still presented.
        DispatchQueue.main.async { [self] in
            if presentingViewController == nil { finish() }
        }
    }

    private func finish() {
        continuation?.resume(returning: chosen)
        continuation = nil
    }
}
