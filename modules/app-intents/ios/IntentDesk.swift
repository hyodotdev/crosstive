import CrosstiveRuntime
import UIKit

/// The intents that wait for JavaScript's answer.
final class IntentDesk: @unchecked Sendable {
    let asked = Broadcast<AskedIntent>(waits: true)

    private let lock = NSLock()
    private var waiting: [String: CheckedContinuation<String, any Error>] = [:]
    /// iOS ends an intent after 30 seconds, without a word to the user.
    private static let limit: UInt64 = 25_000_000_000

    func ask(_ intent: String, _ values: [String: Json], opensApp: Bool) async throws -> String {
        let asked = AskedIntent(id: UUID().uuidString, intent: intent, values: values)
        if opensApp {
            self.asked.send(asked)
            return ""
        }
        let clock = Task {
            try await Task.sleep(nanoseconds: Self.limit)
            end(asked.id, .failure(AppIntentRefusal("This takes too long. Try it in the app.")))
        }
        defer { clock.cancel() }
        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { answer in
                lock.withLock { waiting[asked.id] = answer }
                self.asked.send(asked)
                // iOS may have started the app for this, without a screen.
                Task { @MainActor in AppEvents.shared.startJavaScript() }
                if Task.isCancelled { end(asked.id, .failure(CancellationError())) }
            }
        } onCancel: {
            end(asked.id, .failure(CancellationError()))
        }
    }

    func end(_ id: String, _ result: Result<String, any Error>) {
        // One that nobody heard yet must not run when the app opens later.
        asked.forget { $0.id == id }
        lock.withLock { waiting.removeValue(forKey: id) }?.resume(with: result)
    }
}
