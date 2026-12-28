import CrosstiveRuntime
import VisionKit

/// What the user scanned. The system reads its pages from disk when asked for them.
struct Scan: @unchecked Sendable {
    let pages: VNDocumentCameraScan
}

/// Shows the system's scanner once and waits until the user is done with it.
@MainActor
final class Scanner: NSObject, @preconcurrency VNDocumentCameraViewControllerDelegate {
    private typealias Outcome = Result<Scan?, DocumentScannerError>

    /// A call that still waits for its screen opens none after a reload.
    nonisolated static let reloads = Stops()

    /// The scanner on screen.
    private static var current: Scanner?

    private let answer: CheckedContinuation<Outcome, Never>

    private init(_ answer: CheckedContinuation<Outcome, Never>) {
        self.answer = answer
    }

    /// The scan, or `nil` when the user left the scanner.
    static func show() async throws(DocumentScannerError) -> Scan? {
        guard let host = await AppScreen.ready(), current == nil,
            !reloads.came(after: CallOrder.current)
        else { throw .busy }
        return try await withCheckedContinuation { answer in
            let scanner = Scanner(answer)
            current = scanner
            let screen = VNDocumentCameraViewController()
            screen.delegate = scanner
            host.present(screen, animated: true)
            scanner.watch(screen)
        }.get()
    }

    /// When the app dismisses a screen under the scanner, that one goes too and tells nobody.
    private func watch(_ screen: UIViewController) {
        Task {
            while Self.current === self {
                if screen.presentingViewController == nil {
                    Self.current = nil
                    answer.resume(returning: .success(nil))
                }
                try? await Task.sleep(nanoseconds: 500_000_000)
            }
        }
    }

    private func finish(_ screen: UIViewController, _ outcome: Outcome) {
        guard Self.current === self else { return }
        Self.current = nil
        // The app may open its next screen right after, which needs this one gone.
        screen.dismiss(animated: true) { [answer] in answer.resume(returning: outcome) }
    }

    func documentCameraViewController(
        _ controller: VNDocumentCameraViewController, didFinishWith scan: VNDocumentCameraScan
    ) {
        finish(controller, .success(Scan(pages: scan)))
    }

    func documentCameraViewControllerDidCancel(_ controller: VNDocumentCameraViewController) {
        finish(controller, .success(nil))
    }

    func documentCameraViewController(
        _ controller: VNDocumentCameraViewController, didFailWithError error: any Error
    ) {
        finish(controller, .failure(.failed(message: error.localizedDescription)))
    }
}
