import UIKit

/// The Swift implementation of the KeepAwake module: the idle timer of iOS and tvOS.
final class KeepAwakeModule: KeepAwakeSpec {
    private let screen = Screen()

    init() {}

    func activate(tag: String) async throws(KeepAwakeError) {
        await screen.activate(tag)
    }

    func deactivate(tag: String) async throws(KeepAwakeError) {
        await screen.deactivate(tag)
    }

    func activeTags() async -> [String] {
        await screen.tags
    }

    func javaScriptStopped() {
        // Only the JavaScript that is gone could deactivate its tags.
        let screen = screen
        Task { @MainActor in screen.deactivateAll() }
    }
}

/// The active tags, and the idle timer that follows them, on the main thread.
@MainActor
private final class Screen {
    /// In the order they were activated.
    private(set) var tags: [String] = []

    nonisolated init() {}

    func activate(_ tag: String) {
        if !tags.contains(tag) { tags.append(tag) }
        apply()
    }

    func deactivate(_ tag: String) {
        guard let index = tags.firstIndex(of: tag) else { return }
        tags.remove(at: index)
        apply()
    }

    func deactivateAll() {
        guard !tags.isEmpty else { return }
        tags.removeAll()
        apply()
    }

    /// Called only on a change, so the idle timer stays as other code set it while no tag is active.
    private func apply() {
        UIApplication.shared.isIdleTimerDisabled = !tags.isEmpty
    }
}
