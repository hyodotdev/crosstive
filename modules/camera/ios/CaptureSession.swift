import AVFoundation
import CrosstiveRuntime
import ImageIO

/// What the view wants of the camera.
struct CaptureSettings: Equatable, Sendable {
    var runs = false
    var side = CameraSide.back
    var cameraId: String?
    var mode = CameraMode.photo
    var quality = VideoQuality.fhd
    var flash = FlashMode.off
    var torch = false
    var zoom = 1.0
    var exposure = 0.0
    var mirrored = false
    var photoQuality = 0.9

    /// What the session is set up for. A change of anything else needs no new setup.
    fileprivate var setup: Setup {
        Setup(
            side: side, cameraId: cameraId, mode: mode, quality: mode == .video ? quality : nil)
    }

    fileprivate struct Setup: Equatable {
        let side: CameraSide
        let cameraId: String?
        let mode: CameraMode
        let quality: VideoQuality?
    }
}

/// One capture session. Starting and changing it blocks, so everything runs on its queue.
final class CaptureSession: NSObject, @unchecked Sendable {
    enum Report: Sendable {
        /// The camera with this `uniqueID` is set up and starts.
        case configured(String, CameraInfo)
        case failed(CameraFailure)
    }

    let session = AVCaptureSession()

    private let queue = DispatchQueue(label: "io.github.hyodotdev.crosstive.camera")
    private let report: @MainActor @Sendable (Report) -> Void
    private let photos = AVCapturePhotoOutput()
    private let movies = AVCaptureMovieFileOutput()

    private var settings = CaptureSettings()
    private var setup: CaptureSettings.Setup?
    private var device: AVCaptureDevice?
    private var microphone: AVCaptureDeviceInput?
    private var photo: PhotoCapture?
    private var recording: CheckedContinuation<Result<Recording, CameraError>, Never>?
    /// Whether the recording ends as soon as it has begun.
    private var endsAtStart = false

    init(report: @escaping @MainActor @Sendable (Report) -> Void) {
        self.report = report
        super.init()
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
        center.addObserver(
            self, selector: #selector(pictureChanged),
            name: AVCaptureDevice.subjectAreaDidChangeNotification, object: nil)
    }

    func apply(_ settings: CaptureSettings) {
        queue.async { [self] in
            self.settings = settings
            run()
        }
    }

    // MARK: Running

    private func run() {
        guard settings.runs else { return stop() }
        guard AVCaptureDevice.authorizationStatus(for: .video) == .authorized else {
            stop()
            return fail(.permissionDenied, "The app may not use the camera.")
        }
        // A recording keeps its camera; the change follows when it ends.
        if setup != settings.setup, recording == nil {
            guard let next = AVCaptureDevice.camera(settings.side, id: settings.cameraId) else {
                stop()
                return fail(.unavailable, "The device has no such camera.")
            }
            do {
                setup = nil
                try configure(next)
                setup = settings.setup
                // After the commit: until then the preview shows the camera before.
                send(.configured(next.uniqueID, next.info))
            } catch {
                stop()
                return fail(.failed, error.localizedDescription)
            }
        }
        if !session.isRunning {
            session.startRunning()
        }
        // The light goes off whenever the session stops.
        adjust()
    }

    private func stop() {
        // The output then hands over the file it has.
        endRecording()
        guard session.isRunning else { return }
        session.stopRunning()
    }

    private func configure(_ next: AVCaptureDevice) throws {
        let input = try AVCaptureDeviceInput(device: next)
        defer { tellMicrophone() }
        session.beginConfiguration()
        defer { session.commitConfiguration() }
        session.inputs.forEach(session.removeInput)
        session.outputs.forEach(session.removeOutput)
        microphone = nil
        // The session refuses a camera that lacks the size set for the one before.
        session.sessionPreset = .high
        guard session.canAddInput(input) else { throw AVError(.deviceNotConnected) }
        session.addInput(input)
        guard session.canAddOutput(photos) else { throw AVError(.unknown) }
        session.addOutput(photos)
        switch settings.mode {
        case .photo:
            use([.photo])
        case .video:
            guard session.canAddOutput(movies) else { throw AVError(.unknown) }
            session.addOutput(movies)
            use(settings.quality.presets)
        }
        photos.maxPhotoQualityPrioritization = .quality
        if #available(iOS 16.0, *), session.isMultitaskingCameraAccessSupported {
            session.isMultitaskingCameraAccessEnabled = true
        }
        device = next
    }

    private func use(_ presets: [AVCaptureSession.Preset]) {
        guard let preset = presets.first(where: session.canSetSessionPreset) else { return }
        session.sessionPreset = preset
    }

    private func adjust() {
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
            max(settings.zoom * device.normalZoom, device.minAvailableVideoZoomFactor),
            device.maxAvailableVideoZoomFactor)
        if device.videoZoomFactor != zoom {
            device.videoZoomFactor = zoom
        }
        let exposure = min(
            max(Float(settings.exposure), device.minExposureTargetBias),
            device.maxExposureTargetBias)
        if device.exposureTargetBias != exposure {
            device.setExposureTargetBias(exposure)
        }
    }

    // MARK: Focus

    /// Focuses at a point of the sensor, from `(0, 0)` to `(1, 1)`.
    func focus(_ point: CGPoint) {
        queue.async { [self] in
            guard let device, (try? device.lockForConfiguration()) != nil else { return }
            defer { device.unlockForConfiguration() }
            if device.isFocusPointOfInterestSupported, device.isFocusModeSupported(.autoFocus) {
                device.focusPointOfInterest = point
                device.focusMode = .autoFocus
            }
            if device.isExposurePointOfInterestSupported,
                device.isExposureModeSupported(.continuousAutoExposure)
            {
                device.exposurePointOfInterest = point
                device.exposureMode = .continuousAutoExposure
            }
            // `pictureChanged` then goes back to focusing by itself.
            device.isSubjectAreaChangeMonitoringEnabled = true
        }
    }

    @objc private func pictureChanged() {
        queue.async { [self] in
            guard let device, (try? device.lockForConfiguration()) != nil else { return }
            defer { device.unlockForConfiguration() }
            device.isSubjectAreaChangeMonitoringEnabled = false
            let center = CGPoint(x: 0.5, y: 0.5)
            if device.isFocusPointOfInterestSupported,
                device.isFocusModeSupported(.continuousAutoFocus)
            {
                device.focusPointOfInterest = center
                device.focusMode = .continuousAutoFocus
            }
            if device.isExposurePointOfInterestSupported {
                device.exposurePointOfInterest = center
                device.exposureMode = .continuousAutoExposure
            }
        }
    }

    // MARK: Photos

    func takePhoto(_ options: PhotoOptions?, turned: Turn) async -> Result<Photo, CameraError> {
        await withCheckedContinuation { continuation in
            queue.async { [self] in
                guard session.isRunning, setup != nil else {
                    return continuation.resume(returning: .failure(.notRunning))
                }
                guard photo == nil else { return continuation.resume(returning: .failure(.busy)) }
                let wanted = AVCapturePhotoSettings(format: [
                    AVVideoCodecKey: AVVideoCodecType.jpeg,
                    AVVideoCompressionPropertiesKey: [AVVideoQualityKey: settings.photoQuality],
                ])
                if photos.supportedFlashModes.contains(settings.flash.mode) {
                    wanted.flashMode = settings.flash.mode
                }
                wanted.photoQualityPrioritization = .balanced
                if #available(iOS 18.0, *), options?.sound == false,
                    photos.isShutterSoundSuppressionSupported
                {
                    wanted.isShutterSoundSuppressionEnabled = true
                }
                prepare(photos, turned)
                let capture = PhotoCapture { [self] result in
                    queue.async { [self] in
                        photo = nil
                        continuation.resume(returning: result)
                    }
                }
                photo = capture
                photos.capturePhoto(with: wanted, delegate: capture)
            }
        }
    }

    /// Turns and mirrors what an output writes.
    private func prepare(_ output: AVCaptureOutput, _ turned: Turn) {
        guard let connection = output.connection(with: .video) else { return }
        turned.apply(to: connection)
        if connection.isVideoMirroringSupported {
            connection.automaticallyAdjustsVideoMirroring = false
            connection.isVideoMirrored = settings.mirrored && device?.position == .front
        }
    }

    // MARK: Recording

    /// `isStopped` tells whether the app no longer wants it.
    func record(
        _ options: RecordOptions?, turned: Turn, isStopped: @escaping @Sendable () -> Bool
    ) async -> Result<Recording, CameraError> {
        await withCheckedContinuation { continuation in
            queue.async { [self] in
                guard session.isRunning, let setup else {
                    return continuation.resume(returning: .failure(.notRunning))
                }
                guard setup.mode == .video else {
                    return continuation.resume(returning: .failure(.wrongMode))
                }
                guard recording == nil else {
                    return continuation.resume(returning: .failure(.busy))
                }
                guard !isStopped() else {
                    let message = "The recording was stopped before it began."
                    return continuation.resume(returning: .failure(.failed(message: message)))
                }
                do {
                    try useMicrophone(options?.muted != true)
                } catch {
                    let message = error.localizedDescription
                    return continuation.resume(returning: .failure(.failed(message: message)))
                }
                prepare(movies, turned)
                let longest = options?.maxDurationMs.flatMap { $0 > 0 && $0.isFinite ? $0 : nil }
                movies.maxRecordedDuration =
                    longest.map { CMTime(seconds: $0 / 1000, preferredTimescale: 600) } ?? .invalid
                // Values past `Int64` mean no limit, which is 0.
                let bytes = options?.maxBytes.flatMap { Int64(exactly: $0.rounded(.down)) }
                movies.maxRecordedFileSize = max(bytes ?? 0, 0)
                recording = continuation
                endsAtStart = false
                movies.startRecording(to: .newCapture("mov"), recordingDelegate: self)
            }
        }
    }

    func stopRecording() {
        queue.async { [self] in endRecording() }
    }

    private func endRecording() {
        if movies.isRecording {
            movies.stopRecording()
        } else {
            endsAtStart = recording != nil
        }
    }

    func pauseRecording() {
        guard #available(iOS 18.0, *) else { return }
        queue.async { [self] in
            if movies.isRecording, !movies.isRecordingPaused { movies.pauseRecording() }
        }
    }

    func resumeRecording() {
        guard #available(iOS 18.0, *) else { return }
        queue.async { [self] in
            if movies.isRecordingPaused { movies.resumeRecording() }
        }
    }

    /// The microphone is on only for a recording with sound, so the system shows no sign of it
    /// before.
    private func useMicrophone(_ wanted: Bool) throws {
        guard wanted != (microphone != nil) else { return }
        // Capturing sound sets up the app's audio session itself.
        if wanted { AudioUse.microphone.begin(self) }
        defer { tellMicrophone() }
        session.beginConfiguration()
        defer { session.commitConfiguration() }
        if let microphone {
            session.removeInput(microphone)
            self.microphone = nil
        } else if let device = AVCaptureDevice.default(for: .audio) {
            let input = try AVCaptureDeviceInput(device: device)
            guard session.canAddInput(input) else { throw AVError(.deviceNotConnected) }
            session.addInput(input)
            microphone = input
        }
    }

    private func tellMicrophone() {
        if microphone == nil { AudioUse.microphone.end(self) }
    }

    // MARK: Interruptions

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
            // The view stops the camera in the background itself, and a call that takes the
            // microphone leaves the picture.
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

extension CaptureSession: AVCaptureFileOutputRecordingDelegate {
    func fileOutput(
        _: AVCaptureFileOutput, didStartRecordingTo _: URL, from _: [AVCaptureConnection]
    ) {
        queue.async { [self] in
            if endsAtStart { movies.stopRecording() }
        }
    }

    func fileOutput(
        _: AVCaptureFileOutput, didFinishRecordingTo url: URL, from _: [AVCaptureConnection],
        error: (any Error)?
    ) {
        let finished = (error as NSError?)?.userInfo[AVErrorRecordingSuccessfullyFinishedKey]
        let complete = error == nil || finished as? Bool == true
        let seconds = movies.recordedDuration.seconds
        let message = error?.localizedDescription ?? ""
        queue.async { [self] in
            let recording = recording
            self.recording = nil
            if complete {
                let durationMs = seconds.isFinite ? (seconds * 1000).rounded() : 0
                recording?.resume(
                    returning: .success(
                        Recording(uri: url.absoluteString, durationMs: durationMs)))
            } else {
                try? FileManager.default.removeItem(at: url)
                recording?.resume(returning: .failure(.failed(message: message)))
            }
            // Lets go of the microphone, and makes the change that waited.
            try? useMicrophone(false)
            run()
        }
    }
}

/// Writes one photo and answers once. The output calls it on one queue.
private final class PhotoCapture: NSObject, AVCapturePhotoCaptureDelegate, @unchecked Sendable {
    private let done: @Sendable (Result<Photo, CameraError>) -> Void
    private var result: Result<Photo, CameraError>?

    init(done: @escaping @Sendable (Result<Photo, CameraError>) -> Void) {
        self.done = done
    }

    func photoOutput(
        _: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto,
        error: (any Error)?
    ) {
        result = error.map(failed) ?? write(photo)
    }

    /// The only call that always comes, and the last one: a capture can end without a photo.
    func photoOutput(
        _: AVCapturePhotoOutput, didFinishCaptureFor _: AVCaptureResolvedPhotoSettings,
        error: (any Error)?
    ) {
        done(result ?? failed(error ?? AVError(.unknown)))
    }

    private func write(_ photo: AVCapturePhoto) -> Result<Photo, CameraError> {
        guard let data = photo.fileDataRepresentation(), let size = data.pictureSize else {
            return .failure(.failed(message: "The camera returned no picture."))
        }
        let url = URL.newCapture("jpg")
        do {
            try data.write(to: url)
        } catch {
            return failed(error)
        }
        return .success(Photo(uri: url.absoluteString, width: size.width, height: size.height))
    }

    private func failed(_ error: any Error) -> Result<Photo, CameraError> {
        .failure(.failed(message: error.localizedDescription))
    }
}

extension Data {
    /// The size of the picture as it is seen: the camera keeps a turn in the EXIF data.
    fileprivate var pictureSize: (width: UInt32, height: UInt32)? {
        guard let source = CGImageSourceCreateWithData(self as CFData, nil),
            let values = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
            let width = values[kCGImagePropertyPixelWidth] as? UInt32,
            let height = values[kCGImagePropertyPixelHeight] as? UInt32
        else { return nil }
        let turned = (values[kCGImagePropertyOrientation] as? Int ?? 1) >= 5
        return turned ? (height, width) : (width, height)
    }
}

extension URL {
    fileprivate static func newCapture(_ type: String) -> URL {
        FileManager.default.temporaryDirectory
            .appendingPathComponent("camera-\(UUID().uuidString).\(type)")
    }
}
