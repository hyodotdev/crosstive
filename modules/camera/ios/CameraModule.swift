import AVFoundation
import CrosstiveRuntime
import UIKit

/// The Swift implementation of the Camera module.
final class CameraModule: CameraSpec {
    /// The questions on the screen. A call made meanwhile waits for its answer.
    @MainActor private static var questions: [AVMediaType: Task<Bool, Never>] = [:]

    private let stops = Stops()

    init() {}

    func cameras() async -> [CameraDevice] {
        CameraSide.allCases.flatMap { side in
            side.devices.map {
                CameraDevice(id: $0.uniqueID, name: $0.localizedName, side: side)
            }
        }
    }

    func requestPermission() async throws(CameraError) -> CameraPermission {
        try await Self.ask(.video)
    }

    func permission() async -> CameraPermission {
        Self.access(.video)
    }

    func requestMicrophonePermission() async throws(CameraError) -> CameraPermission {
        try await Self.ask(.audio)
    }

    func microphonePermission() async -> CameraPermission {
        Self.access(.audio)
    }

    func takePhoto(options: PhotoOptions?) async throws(CameraError) -> Photo {
        guard let (session, turn) = await CameraView.running else { throw .notRunning }
        return try await session.takePhoto(options, turned: turn).get()
    }

    func record(options: RecordOptions?) async throws(CameraError) -> Recording {
        let call = CallOrder.current
        guard let (session, turn) = await CameraView.running else { throw .notRunning }
        if options?.muted != true, Self.access(.audio) != .granted { throw .permissionDenied }
        return try await session.record(options, turned: turn) { [stops] in
            stops.came(after: call)
        }.get()
    }

    func stopRecording() {
        stops.add()
        Task { @MainActor in CameraView.running?.0.stopRecording() }
    }

    func pauseRecording() {
        Task { @MainActor in CameraView.running?.0.pauseRecording() }
    }

    func resumeRecording() {
        Task { @MainActor in CameraView.running?.0.resumeRecording() }
    }

    func focus(x: Double, y: Double) {
        Task { @MainActor in CameraView.current?.focus(CGPoint(x: x, y: y)) }
    }

    private static func access(_ type: AVMediaType) -> CameraPermission {
        switch AVCaptureDevice.authorizationStatus(for: type) {
        case .authorized: .granted
        case .notDetermined: .notAsked
        case .denied, .restricted: .denied
        @unknown default: .denied
        }
    }

    @MainActor
    private static func ask(_ type: AVMediaType) async throws(CameraError) -> CameraPermission {
        let access = access(type)
        guard access == .notAsked else { return access }
        if let question = questions[type] { return await question.value ? .granted : .denied }
        guard UIApplication.shared.applicationState != .background else { throw .busy }
        let question = Task { await AVCaptureDevice.requestAccess(for: type) }
        questions[type] = question
        defer { questions[type] = nil }
        return await question.value ? .granted : .denied
    }
}
