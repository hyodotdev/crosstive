import AVFoundation
import CrosstiveRuntime
import UIKit

/// The camera's picture, which fills the view and is cut off at its edges.
public final class CameraView: UIView, CameraViewSpec {
    public var events = CameraViewEvents()

    /// The view the module acts on: the one that started last.
    private(set) static weak var current: CameraView?

    /// Its session while the camera shows its picture, and how to turn what it writes.
    static var running: (CaptureSession, Turn)? {
        guard let current, let capture = current.capture, current.starting == nil,
            current.info != nil
        else { return nil }
        return (capture, current.captureTurn)
    }

    private var capture: CaptureSession?
    private var props: CameraViewProps?

    /// The camera that starts, until the picture shows and `started` went out.
    private var starting: CameraInfo?
    private var info: CameraInfo?
    /// The failure the app knows of, so trying again does not repeat it.
    private var failure: CameraFailureReason?

    private var previewing: NSKeyValueObservation?
    /// Tells when the picture has to turn: the coordinator from iOS 17, the scene on iOS 16.
    private var rotation: NSKeyValueObservation?
    /// `AVCaptureDevice.RotationCoordinator`, from iOS 17.
    private var rotationCoordinator: AnyObject?

    public override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self }

    private var preview: AVCaptureVideoPreviewLayer {
        // `layerClass` makes it one.
        layer as! AVCaptureVideoPreviewLayer
    }

    public override init(frame: CGRect) {
        super.init(frame: frame)
        backgroundColor = .black
        let capture = CaptureSession { [weak self] in self?.receive($0) }
        self.capture = capture
        preview.session = capture.session
        previewing = preview.observe(\.isPreviewing) { [weak self] _, _ in
            DispatchQueue.main.async { self?.previewingChanged() }
        }
        let center = NotificationCenter.default
        center.addObserver(
            self, selector: #selector(applicationChanged),
            name: UIApplication.didEnterBackgroundNotification, object: nil)
        // Also comes after the user answered the question for the camera.
        center.addObserver(
            self, selector: #selector(applicationChanged),
            name: UIApplication.didBecomeActiveNotification, object: nil)
        if #unavailable(iOS 16.0) {
            center.addObserver(
                self, selector: #selector(deviceTurned),
                name: UIDevice.orientationDidChangeNotification, object: nil)
        }
    }

    /// The view is created in code only.
    @available(*, unavailable)
    required init?(coder: NSCoder) {
        nil
    }

    public func update(_ props: CameraViewProps) {
        self.props = props
        preview.videoGravity = props.fit == .contain ? .resizeAspect : .resizeAspectFill
        apply()
    }

    public override func willMove(toSuperview newSuperview: UIView?) {
        super.willMove(toSuperview: newSuperview)
        if newSuperview == nil {
            // Removed for good: the camera stops, and nothing more reaches the app.
            events = CameraViewEvents()
        }
    }

    public override func didMoveToWindow() {
        super.didMoveToWindow()
        followInterface()
        apply()
    }

    public override func layoutSubviews() {
        super.layoutSubviews()
        turn()
    }

    func focus(_ point: CGPoint) {
        guard info != nil else { return }
        capture?.focus(preview.captureDevicePointConverted(fromLayerPoint: point))
    }

    @objc private func applicationChanged() {
        apply()
    }

    private func apply() {
        guard let props else { return }
        let runs =
            window != nil && props.paused != true
            && UIApplication.shared.applicationState != .background
        if runs {
            Self.current = self
        } else {
            failure = nil
        }
        let finite = { (value: Double?) in value.flatMap { $0.isFinite ? $0 : nil } }
        capture?.apply(
            CaptureSettings(
                runs: runs,
                side: props.side ?? .back,
                cameraId: props.cameraId,
                mode: props.mode ?? .photo,
                quality: props.videoQuality ?? .fhd,
                flash: props.flash ?? .off,
                torch: props.torch ?? false,
                zoom: finite(props.zoom) ?? 1,
                exposure: finite(props.exposure) ?? 0,
                mirrored: props.mirrored ?? false,
                photoQuality: min(max(finite(props.photoQuality) ?? 0.9, 0), 1)))
    }

    private func receive(_ report: CaptureSession.Report) {
        switch report {
        case .configured(let id, let info):
            self.info = info
            starting = info
            follow(AVCaptureDevice(uniqueID: id))
            previewingChanged()
        case .failed(let next):
            guard failure != next.reason else { return }
            failure = next.reason
            events.failed(next)
        }
    }

    /// Reports `started` once the picture shows, also when it comes back after a stop.
    private func previewingChanged() {
        guard preview.isPreviewing else {
            starting = info
            return
        }
        guard let started = starting else { return }
        starting = nil
        failure = nil
        turn()
        events.started(started)
    }

    // MARK: Rotation

    /// How to turn a photo or a video. The device tells from iOS 17, also when the interface is
    /// locked.
    private var captureTurn: Turn {
        if #available(iOS 17.0, *) {
            let coordinator = rotationCoordinator as? AVCaptureDevice.RotationCoordinator
            return .angle(coordinator?.videoRotationAngleForHorizonLevelCapture ?? 0)
        } else {
            return interfaceTurn
        }
    }

    @available(iOS, deprecated: 17, message: "Use AVCaptureDevice.RotationCoordinator")
    private var interfaceTurn: Turn {
        .interface(window?.windowScene?.interfaceOrientation ?? .portrait)
    }

    /// Keeps the picture upright however the device and the interface turn.
    private func follow(_ device: AVCaptureDevice?) {
        guard #available(iOS 17.0, *), let device else { return turn() }
        let coordinator = AVCaptureDevice.RotationCoordinator(device: device, previewLayer: preview)
        rotationCoordinator = coordinator
        turn()
        // It changes on the main thread.
        rotation = coordinator.observe(\.videoRotationAngleForHorizonLevelPreview) {
            [weak self] _, _ in
            MainActor.assumeIsolated { self?.turn() }
        }
    }

    /// On iOS 16 the interface turns the picture, also when the view keeps its size.
    private func followInterface() {
        guard #unavailable(iOS 17.0) else { return }
        if #available(iOS 16.0, *) {
            rotation = window?.windowScene?.observe(\.effectiveGeometry) { [weak self] _, _ in
                MainActor.assumeIsolated { self?.turn() }
            }
        }
    }

    /// The same on iOS 15, whose scene does not tell.
    @objc private func deviceTurned() {
        // The window turns in its own observer of this notification, so read after it.
        DispatchQueue.main.async { [weak self] in self?.turn() }
    }

    /// Turns the picture again: a new connection starts without an angle, and before iOS 17 the
    /// interface sets it.
    private func turn() {
        guard let connection = preview.connection else { return }
        if #available(iOS 17.0, *) {
            guard let coordinator = rotationCoordinator as? AVCaptureDevice.RotationCoordinator
            else { return }
            Turn.angle(coordinator.videoRotationAngleForHorizonLevelPreview).apply(to: connection)
        } else {
            interfaceTurn.apply(to: connection)
        }
    }
}
