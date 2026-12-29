import AVFoundation

/// What the view wants of the camera.
struct CameraSettings: Equatable, Sendable {
    var runs = false
    var side = CameraSide.back
    var formats = BarcodeFormat.allCases
    var torch = false
    var zoom = 1.0
}

extension CameraSide {
    static let allCases: [CameraSide] = [.back, .front]

    /// The back camera that also has the ultra wide lens, where there is one: the system changes
    /// to that lens for a code too close for the other.
    var device: AVCaptureDevice? {
        let types: [AVCaptureDevice.DeviceType] =
            self == .back
            ? [.builtInTripleCamera, .builtInDualWideCamera, .builtInWideAngleCamera]
            : [.builtInWideAngleCamera, .builtInTrueDepthCamera]
        return AVCaptureDevice.DiscoverySession(
            deviceTypes: types, mediaType: .video, position: self == .back ? .back : .front
        ).devices.first
    }
}

extension AVCaptureDevice {
    /// The `videoZoomFactor` that looks like 1 to the user. A camera that starts at its ultra
    /// wide lens reaches the usual one at the first switch.
    fileprivate var normalZoom: Double {
        guard constituentDevices.first?.deviceType == .builtInUltraWideCamera else { return 1 }
        return virtualDeviceSwitchOverVideoZoomFactors.first?.doubleValue ?? 1
    }

    fileprivate var info: CameraInfo {
        CameraInfo(hasTorch: hasTorch, maxZoom: maxAvailableVideoZoomFactor / normalZoom)
    }
}

/// One capture session. Starting and changing it blocks, so everything runs on its queue.
final class Camera: NSObject, @unchecked Sendable {
    enum Report: Sendable {
        /// The camera with this `uniqueID` is set up and starts.
        case configured(String, CameraInfo)
        case failed(CameraFailure)
    }

    let session = AVCaptureSession()
    let output = AVCaptureMetadataOutput()

    private let queue = DispatchQueue(label: "io.github.hyodotdev.crosstive.barcode-scanner")
    private let report: @MainActor @Sendable (Report) -> Void
    private var settings = CameraSettings()
    private var device: AVCaptureDevice?
    private var side: CameraSide?

    init(report: @escaping @MainActor @Sendable (Report) -> Void) {
        self.report = report
        super.init()
        // The scanner has no sound, so the session leaves the app's audio alone.
        session.automaticallyConfiguresApplicationAudioSession = false
        let center = NotificationCenter.default
        center.addObserver(
            self, selector: #selector(wasInterrupted),
            name: AVCaptureSession.wasInterruptedNotification, object: session)
        center.addObserver(
            self, selector: #selector(interruptionEnded),
            name: AVCaptureSession.interruptionEndedNotification, object: session)
        center.addObserver(
            self, selector: #selector(failedWhileRunning),
            name: AVCaptureSession.runtimeErrorNotification, object: session)
    }

    func apply(_ settings: CameraSettings) {
        queue.async { [self] in
            self.settings = settings
            run()
        }
    }

    private func run() {
        guard settings.runs else { return stop() }
        guard AVCaptureDevice.authorizationStatus(for: .video) == .authorized else {
            stop()
            return fail(.permissionDenied, "The app may not use the camera.")
        }
        do {
            guard try configure() else {
                stop()
                return fail(.unavailable, "The device has no such camera.")
            }
        } catch {
            stop()
            return fail(.failed, error.localizedDescription)
        }
        if !session.isRunning {
            session.startRunning()
        }
        // The light goes off whenever the session stops.
        applyTorchAndZoom()
    }

    private func stop() {
        guard session.isRunning else { return }
        session.stopRunning()
    }

    /// Connects the camera of the side and sets what it looks for. Returns whether there is one.
    private func configure() throws -> Bool {
        if side != settings.side {
            guard let next = settings.side.device else { return false }
            side = nil
            try connect(AVCaptureDeviceInput(device: next))
            side = settings.side
            device = next
            // The zoom is known once the camera has the format of the session.
            send(.configured(next.uniqueID, next.info))
        }
        // The camera throws for a type it does not have.
        let types = settings.formats.flatMap(\.metadataTypes)
            .filter(output.availableMetadataObjectTypes.contains)
        if Set(types) != Set(output.metadataObjectTypes) {
            output.metadataObjectTypes = types
        }
        return true
    }

    private func connect(_ input: AVCaptureDeviceInput) throws {
        session.beginConfiguration()
        defer { session.commitConfiguration() }
        for old in session.inputs {
            session.removeInput(old)
        }
        // The session refuses a camera that lacks the size set for the one before.
        session.sessionPreset = .high
        guard session.canAddInput(input) else { throw AVError(.deviceNotConnected) }
        session.addInput(input)
        if session.outputs.isEmpty {
            guard session.canAddOutput(output) else { throw AVError(.unknown) }
            session.addOutput(output)
        }
        if session.canSetSessionPreset(.hd1920x1080) {
            session.sessionPreset = .hd1920x1080
        }
        if #available(iOS 16.0, *), session.isMultitaskingCameraAccessSupported {
            session.isMultitaskingCameraAccessEnabled = true
        }
    }

    private func applyTorchAndZoom() {
        // Another app that holds the camera locked keeps its settings until the next change.
        guard let device, (try? device.lockForConfiguration()) != nil else { return }
        defer { device.unlockForConfiguration() }
        let torch: AVCaptureDevice.TorchMode = settings.torch ? .on : .off
        // A hot device refuses the light.
        if device.torchMode != torch, device.isTorchModeSupported(torch),
            device.isTorchAvailable || torch == .off
        {
            device.torchMode = torch
        }
        let zoom = min(
            max(settings.zoom, 1) * device.normalZoom, device.maxAvailableVideoZoomFactor)
        if device.videoZoomFactor != zoom {
            device.videoZoomFactor = zoom
        }
    }

    @objc private func wasInterrupted(_ notification: Notification) {
        let value = notification.userInfo?[AVCaptureSessionInterruptionReasonKey] as? Int
        switch value.flatMap(AVCaptureSession.InterruptionReason.init) {
        case .videoDeviceInUseByAnotherClient:
            fail(.busy, "Another app or view uses the camera.")
        case .videoDeviceNotAvailableWithMultipleForegroundApps:
            fail(.busy, "The camera does not run while several apps share the screen.")
        case .videoDeviceNotAvailableDueToSystemPressure:
            fail(.failed, "The device is too hot for the camera.")
        default:
            // The view stops the camera in the background itself, and the session has no sound.
            break
        }
    }

    /// The session goes on by itself, without the light and the zoom.
    @objc private func interruptionEnded() {
        queue.async { [self] in run() }
    }

    @objc private func failedWhileRunning(_ notification: Notification) {
        let error = notification.userInfo?[AVCaptureSessionErrorKey] as? AVError
        queue.async { [self] in
            // A session without a camera fails too, and `run` has said why there is none.
            guard device != nil else { return }
            if error?.code == .mediaServicesWereReset {
                run()
            } else {
                fail(.failed, error?.localizedDescription ?? "The camera stopped.")
            }
        }
    }

    private func fail(_ reason: CameraFailureReason, _ message: String) {
        send(.failed(CameraFailure(reason: reason, message: message)))
    }

    private func send(_ value: Report) {
        let report = report
        DispatchQueue.main.async { report(value) }
    }
}
