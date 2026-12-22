import Foundation

/// Keeps a control on the value the app holds. The control moves at once when the user changes
/// it, and moves back when the app does not take the new value.
@MainActor
final class HeldValue<Value: Equatable> {
    /// Moves the control. Called only when the user does not hold it.
    var show: (Value) -> Void = { _ in }
    /// Whether the user holds the control.
    var isBusy: () -> Bool = { false }

    private var held: Value
    /// The value the user chose that the app has not answered yet.
    private var reported: Value?
    private var answer: Task<Void, Never>?

    /// How long the app has to answer: a JavaScript turn, a React commit, and a hop back to the
    /// main thread take well under this.
    private static var answerTime: UInt64 { 250_000_000 }

    init(_ value: Value) {
        held = value
    }

    /// The app passed `value`.
    func take(_ value: Value) {
        held = value
        if let reported {
            // Props sent before the app saw the report wait for the answer.
            guard value == reported else { return }
            self.reported = nil
            answer?.cancel()
            return
        }
        settle()
    }

    /// The user chose `value`.
    func report(_ value: Value) {
        reported = value
        wait()
    }

    private func settle() {
        if isBusy() { wait() } else { show(held) }
    }

    private func wait() {
        answer?.cancel()
        answer = Task { [weak self] in
            try? await Task.sleep(nanoseconds: Self.answerTime)
            guard !Task.isCancelled, let self else { return }
            reported = nil
            settle()
        }
    }
}
