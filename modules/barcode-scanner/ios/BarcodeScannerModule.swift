import AVFoundation
import CrosstiveRuntime
import UIKit

/// The Swift implementation of the BarcodeScanner module.
final class BarcodeScannerModule: BarcodeScannerSpec {
    /// The question on the screen. A call made meanwhile waits for its answer.
    @MainActor private static var question: Task<Bool, Never>?

    init() {}

    func available() async -> Bool {
        CameraSide.allCases.contains { $0.device != nil }
    }

    func requestPermission() async throws(BarcodeScannerError) -> CameraAccess {
        let access = await permission()
        guard access == .notAsked else { return access }
        return try await Self.ask() ? .granted : .denied
    }

    func permission() async -> CameraAccess {
        switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized: .granted
        case .notDetermined: .notAsked
        case .denied, .restricted: .denied
        @unknown default: .denied
        }
    }

    func read(
        uri: String, formats: [BarcodeFormat]?
    ) async throws(BarcodeScannerError) -> [Barcode] {
        guard let url = URL(string: uri), url.isFileURL else { throw .imageUnreadable }
        // Decoding a large picture takes a while and does not suspend.
        let picture = await Task.detached { Picture(url) }.value
        guard let picture else { throw .imageUnreadable }
        let wanted = formats ?? []
        do {
            return try await picture.barcodes(wanted.isEmpty ? BarcodeFormat.allCases : wanted)
        } catch {
            throw .failed(message: error.localizedDescription)
        }
    }

    @MainActor
    private static func ask() async throws(BarcodeScannerError) -> Bool {
        if let question { return await question.value }
        guard UIApplication.shared.applicationState != .background else { throw .busy }
        let task = Task { await AVCaptureDevice.requestAccess(for: .video) }
        question = task
        defer { question = nil }
        return await task.value
    }
}
