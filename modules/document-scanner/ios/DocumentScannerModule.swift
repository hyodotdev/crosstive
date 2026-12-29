import AVFoundation
import CrosstiveRuntime
import VisionKit

/// The Swift implementation of the DocumentScanner module.
final class DocumentScannerModule: DocumentScannerSpec {
    init() {}

    func isAvailable() async -> Bool {
        // The simulator has the scanner but no camera.
        await VNDocumentCameraViewController.isSupported
            && AVCaptureDevice.default(for: .video) != nil
    }

    func scan(options: ScanOptions?) async throws(DocumentScannerError) -> ScannedDocument? {
        guard await isAvailable() else { throw .unavailable }
        // Without the camera the scanner opens and stays black.
        guard await AVCaptureDevice.requestAccess(for: .video) else { throw .permissionDenied }
        guard let scan = try await Scanner.show() else { return nil }
        let limit = options?.pageLimit.map { max(1, Int($0)) } ?? .max
        // Writing takes a moment for each page, so it runs away from the main thread.
        return try await Task.detached {
            Result { () throws(DocumentScannerError) in
                try Pages.write(scan, limit: limit, asPDF: options?.pdf == true)
            }
        }.value.get()
    }

    func javaScriptStopped() { Scanner.reloads.add() }
}
