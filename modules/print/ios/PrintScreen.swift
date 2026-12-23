import CrosstiveRuntime
import UIKit

/// Shows the system's print screen and waits until it closes and its job is handed over.
@MainActor
final class PrintScreen: NSObject, UIPrintInteractionControllerDelegate {
    enum Content {
        case page(Page)
        case file(URL)
    }

    /// Set from the call on, so the HTML of a second call is not even loaded.
    private static var isOpen = false
    private var continuation: CheckedContinuation<Result<Bool, PrintError>, Never>?
    private var hasJob = false

    static func show(
        _ options: PrintOptions, _ load: @MainActor () async throws(PrintError) -> Content
    ) async throws(PrintError) -> Bool {
        guard UIPrintInteractionController.isPrintingAvailable else { throw .unavailable }
        guard await AppScreen.ready() != nil, !isOpen else { throw .busy }
        isOpen = true
        defer { isOpen = false }
        let content = try await load()
        // The app may have left the screen while the page loaded.
        guard let host = await AppScreen.ready() else { throw .busy }

        let controller = UIPrintInteractionController.shared
        let info = UIPrintInfo.printInfo()
        info.outputType = .general
        info.orientation = options.landscape == true ? .landscape : .portrait
        if let name = options.name, !name.isEmpty { info.jobName = name }
        controller.printInfo = info
        controller.printPageRenderer = nil
        controller.printingItems = nil
        switch content {
        case .page(let page):
            controller.printingItem = nil
            controller.printFormatter = page.formatter
        case .file(let url):
            controller.printFormatter = nil
            controller.printingItem = url
        }
        let screen = PrintScreen()
        controller.delegate = screen
        let result = await withCheckedContinuation { continuation in
            screen.continuation = continuation
            screen.present(controller, over: host)
        }
        // The controller is the app's only one: leave nothing of this job in it.
        controller.delegate = nil
        controller.printFormatter = nil
        controller.printingItem = nil
        // The formatter draws from the page until here, and the controller keeps no delegate.
        withExtendedLifetime((content, screen)) {}
        return try result.get()
    }

    private func present(_ controller: UIPrintInteractionController, over host: UIViewController) {
        let done: UIPrintInteractionController.CompletionHandler = {
            [weak self] _, printed, error in
            if let error {
                self?.answer(.failure(.failed(message: error.localizedDescription)))
            } else {
                self?.answer(.success(printed))
            }
        }
        let shown: Bool
        if host.traitCollection.userInterfaceIdiom == .pad, let view = host.view {
            // An iPad shows a popover, which points at the middle of the app.
            let middle = CGRect(x: view.bounds.midX, y: view.bounds.midY, width: 1, height: 1)
            shown = controller.present(
                from: middle, in: view, animated: true, completionHandler: done)
        } else {
            shown = controller.present(animated: true, completionHandler: done)
        }
        if !shown { answer(.failure(.busy)) }
    }

    func printInteractionControllerWillStartJob(_: UIPrintInteractionController) { hasJob = true }

    /// The completion handler answers. This ends a call it never answers, such as one whose screen
    /// went away with a controller the app dismissed.
    func printInteractionControllerDidDismissPrinterOptions(_: UIPrintInteractionController) {
        Task {
            try? await Task.sleep(nanoseconds: 10_000_000_000)
            if !hasJob { answer(.success(false)) }
        }
    }

    private func answer(_ result: Result<Bool, PrintError>) {
        continuation?.resume(returning: result)
        continuation = nil
    }
}
