import AVFoundation
import CrosstiveRuntime
import UIKit

/// The camera's picture, which fills the view and is cut off at its edges.
public final class BarcodeScannerView: UIView, BarcodeScannerViewSpec {
    public var events = BarcodeScannerViewEvents()

    private var camera: Camera?
    private var props: BarcodeScannerViewProps?
    private var sightings = Sightings()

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
        preview.videoGravity = .resizeAspectFill
        let camera = Camera { [weak self] in self?.receive($0) }
        self.camera = camera
        preview.session = camera.session
        camera.output.setMetadataObjectsDelegate(self, queue: .main)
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

    public func update(_ props: BarcodeScannerViewProps) {
        self.props = props
        apply()
    }

    public override func willMove(toSuperview newSuperview: UIView?) {
        super.willMove(toSuperview: newSuperview)
        if newSuperview == nil {
            // Removed for good: the camera stops, and nothing more reaches the app.
            events = BarcodeScannerViewEvents()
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

    @objc private func applicationChanged() {
        apply()
    }

    private func apply() {
        guard let props else { return }
        let formats = props.formats ?? []
        let runs =
            window != nil && props.paused != true
            && UIApplication.shared.applicationState != .background
        if !runs {
            failure = nil
        }
        camera?.apply(
            CameraSettings(
                runs: runs,
                side: props.camera ?? .back,
                formats: formats.isEmpty ? BarcodeFormat.allCases : formats,
                torch: props.torch ?? false,
                zoom: props.zoom.flatMap { $0.isFinite ? $0 : nil } ?? 1))
    }

    private func receive(_ report: Camera.Report) {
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

    /// Keeps the picture upright however the device and the interface turn.
    private func follow(_ device: AVCaptureDevice?) {
        if #available(iOS 17.0, *) {
            guard let device else { return }
            let coordinator = AVCaptureDevice.RotationCoordinator(
                device: device, previewLayer: preview)
            rotationCoordinator = coordinator
            turn(coordinator.videoRotationAngleForHorizonLevelPreview)
            // It changes on the main thread.
            rotation = coordinator.observe(
                \.videoRotationAngleForHorizonLevelPreview, options: .new
            ) { [weak self] _, change in
                guard let angle = change.newValue else { return }
                MainActor.assumeIsolated { self?.turn(angle) }
            }
        } else {
            turnWithInterface()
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
        if #available(iOS 17.0, *) {
            let coordinator = rotationCoordinator as? AVCaptureDevice.RotationCoordinator
            guard let coordinator else { return }
            turn(coordinator.videoRotationAngleForHorizonLevelPreview)
        } else {
            turnWithInterface()
        }
    }

    @available(iOS 17.0, *)
    private func turn(_ angle: CGFloat) {
        guard let connection = preview.connection, connection.isVideoRotationAngleSupported(angle)
        else { return }
        connection.videoRotationAngle = angle
    }

    @available(iOS, deprecated: 17, message: "Use AVCaptureDevice.RotationCoordinator")
    private func turnWithInterface() {
        guard let connection = preview.connection, connection.isVideoOrientationSupported,
            let interface = window?.windowScene?.interfaceOrientation,
            let orientation = AVCaptureVideoOrientation(rawValue: interface.rawValue)
        else { return }
        connection.videoOrientation = orientation
    }
}

extension BarcodeScannerView: AVCaptureMetadataOutputObjectsDelegate {
    // The output calls this on the main queue, as `init` asks.
    public nonisolated func metadataOutput(
        _: AVCaptureMetadataOutput, didOutput objects: [AVMetadataObject],
        from _: AVCaptureConnection
    ) {
        nonisolated(unsafe) let objects = objects
        MainActor.assumeIsolated { read(objects) }
    }

    private func read(_ objects: [AVMetadataObject]) {
        // A picture that was on its way when the view paused.
        guard let props, props.paused != true, window != nil else { return }
        for object in objects {
            guard
                let code = preview.transformedMetadataObject(for: object)
                    as? AVMetadataMachineReadableCodeObject,
                let value = code.stringValue,
                let format = BarcodeFormat.allCases.first(where: {
                    $0.metadataTypes.contains(code.type)
                }),
                // The camera sees more than the view shows.
                bounds.intersects(code.bounds),
                sightings.isNew(format, value, at: object.time.seconds)
            else { continue }
            events.scanned(
                Barcode(value: value, format: format, bounds: BarcodeBounds(code.bounds)))
        }
    }
}
