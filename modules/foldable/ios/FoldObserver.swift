#if canImport(UIKit, _version: 9127.0.85)
    import CrosstiveRuntime
    import UIKit

    /// Watches the fold from a view behind the app's own, because UIKit tells it to views only.
    @MainActor
    final class FoldObserver {
        private let changes: Broadcast<FoldChange>
        private var view: UIView?
        private var last: FoldState?
        private var isKnown = false
        private var watch: (any NSObjectProtocol)?

        nonisolated init(changes: Broadcast<FoldChange>) { self.changes = changes }

        func start() {
            guard #available(iOS 27.1, *) else { return }
            // There may be no window yet, and another one may take the place of this one.
            watch =
                watch
                ?? NotificationCenter.default.addObserver(
                    forName: UIWindow.didBecomeKeyNotification, object: nil, queue: .main
                ) { [weak self] _ in MainActor.assumeIsolated { self?.start() } }
            let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
            let scene = scenes.first { $0.activationState == .foregroundActive } ?? scenes.first
            guard view?.window == nil, let window = scene?.keyWindow else { return }
            view?.removeFromSuperview()
            let view = FoldView(frame: window.bounds) { [weak self] in self?.report($0) }
            window.insertSubview(view, at: 0)
            self.view = view
        }

        func stop() {
            watch.map(NotificationCenter.default.removeObserver)
            watch = nil
            view?.removeFromSuperview()
            view = nil
            last = nil
            isKnown = false
        }

        /// UIKit tells the hinge a moment after the view is in the window.
        func state() async -> FoldState? {
            start()
            for _ in 0..<20 where !isKnown { try? await Task.sleep(nanoseconds: 25_000_000) }
            return last
        }

        private func report(_ state: FoldState?) {
            let isChange = isKnown && state != last
            isKnown = true
            last = state
            if isChange { changes.send(FoldChange(state: state)) }
        }
    }

    /// As large as the window, so the fold's place in it is the one in the window.
    @available(iOS 27.1, *)
    private final class FoldView: UIView {
        private let report: (FoldState?) -> Void
        private var hinge: UIHinge?
        private var isTold = false

        init(frame: CGRect, report: @escaping (FoldState?) -> Void) {
            self.report = report
            super.init(frame: frame)
            autoresizingMask = [.flexibleWidth, .flexibleHeight]
            isUserInteractionEnabled = false
            isAccessibilityElement = false
            addInteraction(
                UIHingeInteraction { [weak self] _, update in
                    guard let self else { return }
                    hinge = update.hinge
                    isTold = true
                    setNeedsLayout()
                })
        }

        @available(*, unavailable)
        required init?(coder _: NSCoder) { nil }

        // UIKit calls this again when a region that it reads changes.
        override func layoutSubviews() {
            super.layoutSubviews()
            let region = reservedRegions(kind: .division, options: .includeInactive).first
            guard isTold else { return }
            // A device that does not fold may still tell a hinge, of an unknown status and no fold.
            let folds = hinge.map { $0.status != .unknown || region != nil } ?? false
            report(folds ? hinge.map { FoldState($0, region) } : nil)
        }
    }

    @available(iOS 27.1, *)
    extension FoldState {
        @MainActor
        fileprivate init(_ hinge: UIHinge, _ region: UIView.ReservedRegion?) {
            let degrees = (hinge.angle * 180 / .pi).rounded()
            let posture: Posture =
                switch hinge.status {
                case .closed: .closed
                case .partiallyOpen: .halfOpen
                case .fullyOpen: .flat
                default: degrees < 10 ? .closed : degrees > 170 ? .flat : .halfOpen
                }
            self.init(
                posture: posture, angle: UInt16(clamping: Int(degrees)),
                fold: region.map { region in
                    Fold(
                        direction: region.frame.width > region.frame.height
                            ? .horizontal : .vertical,
                        x: region.frame.minX, y: region.frame.minY,
                        width: region.frame.width, height: region.frame.height,
                        partsWindow: region.isActive)
                })
        }
    }
#endif
