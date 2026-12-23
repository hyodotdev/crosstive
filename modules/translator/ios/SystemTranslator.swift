import CrosstiveRuntime
import SwiftUI
import Translation

/// Translates with the system's Translation framework.
@available(iOS 18.0, *)
@MainActor
enum SystemTranslator {
    nonisolated static func languages() async -> [String] {
        await LanguageAvailability().supportedLanguages.map(\.minimalIdentifier).sorted()
    }

    nonisolated static func availability(_ from: String, _ to: String) async
        -> TranslatorAvailability
    {
        switch await status(from, to) {
        case .installed: .available
        case .supported: .downloadable
        default: .unsupported
        }
    }

    static func prepare(_ from: String, _ to: String) async throws(TranslatorError) {
        switch await status(from, to) {
        case .installed: return
        case .supported: break
        default: throw .unsupportedLanguages
        }
        _ = try await onScreen(from, to) { session in
            try await session.prepareTranslation()
            return []
        }
    }

    static func translate(_ texts: [String], _ from: String, _ to: String)
        async throws(TranslatorError) -> [String]
    {
        let status = await status(from, to)
        guard status != .unsupported else { throw .unsupportedLanguages }
        if #available(iOS 26.0, *), status == .installed {
            do {
                let session = TranslationSession(
                    installedSource: .init(identifier: from), target: .init(identifier: to))
                return try await run(session, texts)
            } catch {
                throw .failed(message: error.localizedDescription)
            }
        }
        return try await onScreen(from, to) { try await run($0, texts) }
    }

    nonisolated private static func status(_ from: String, _ to: String) async
        -> LanguageAvailability.Status
    {
        await LanguageAvailability().status(
            from: .init(identifier: from), to: .init(identifier: to))
    }

    nonisolated private static func run(_ session: TranslationSession, _ texts: [String])
        async throws -> [String]
    {
        try await session.translations(from: texts.map { .init(sourceText: $0) }).map(\.targetText)
    }

    /// The work before, so that the system asks for one download at a time.
    private static var last: Task<Void, Never>?

    /// Runs `work` with a session that may ask the user for a download, which only a SwiftUI view
    /// on screen gets.
    private static func onScreen(
        _ from: String, _ to: String,
        _ work: @escaping @Sendable (TranslationSession) async throws -> [String]
    ) async throws(TranslatorError) -> [String] {
        let before = last
        let task = Task { () -> Result<[String], any Error> in
            await before?.value
            guard let top = await openScreen() else { return .failure(NoScreen()) }
            return await withCheckedContinuation { continuation in
                SessionView.show(from, to, on: top, work) { continuation.resume(returning: $0) }
            }
        }
        last = Task { _ = await task.value }
        do {
            return try await task.value.get()
        } catch let error as TranslatorError {
            throw error
        } catch {
            // The system has no error of its own for a user who refused.
            guard await status(from, to) == .installed else { throw .notDownloaded }
            throw .failed(message: error.localizedDescription)
        }
    }

    /// The screen to work on, once one that closes is gone. `nil` while the app is not on screen.
    private static func openScreen() async -> UIViewController? {
        for _ in 0..<20 where AppScreen.top == nil {
            try? await Task.sleep(nanoseconds: 50_000_000)
        }
        return AppScreen.top
    }
}

private struct NoScreen: LocalizedError {
    var errorDescription: String? { "The system translates only while the app is on screen." }
}

/// A view that shows nothing and gets a session from the system.
@available(iOS 18.0, *)
private struct SessionView: View {
    let configuration: TranslationSession.Configuration
    let work: @Sendable (TranslationSession) async -> Void

    var body: some View {
        Color.clear.translationTask(configuration) { session in
            nonisolated(unsafe) let session = session
            await work(session)
        }
    }

    /// Adds the view to `top` until `work` is done.
    static func show(
        _ from: String, _ to: String, on top: UIViewController,
        _ work: @escaping @Sendable (TranslationSession) async throws -> [String],
        done: @escaping @MainActor (Result<[String], any Error>) -> Void
    ) {
        let holder = Holder()
        let configuration = TranslationSession.Configuration(
            source: .init(identifier: from), target: .init(identifier: to))
        let screen = UIHostingController(
            rootView: SessionView(configuration: configuration) { session in
                guard await holder.begin() else { return }
                let result: Result<[String], any Error>
                do { result = .success(try await work(session)) } catch { result = .failure(error) }
                await holder.finish(result)
            })
        holder.screen = screen
        holder.done = done
        screen.view.frame = CGRect(x: 0, y: 0, width: 1, height: 1)
        screen.view.backgroundColor = .clear
        screen.view.isUserInteractionEnabled = false
        screen.view.accessibilityElementsHidden = true
        top.addChild(screen)
        top.view.addSubview(screen.view)
        screen.didMove(toParent: top)
        // No session comes when `top` goes away first.
        Task {
            try? await Task.sleep(nanoseconds: 10_000_000_000)
            if !holder.hasBegun { holder.finish(.failure(NoScreen())) }
        }
    }

    /// Takes the view away once.
    @MainActor
    private final class Holder {
        var screen: UIViewController?
        var done: ((Result<[String], any Error>) -> Void)?
        private(set) var hasBegun = false

        /// `false` when the wait for the session is over.
        func begin() -> Bool {
            hasBegun = true
            return done != nil
        }

        func finish(_ result: Result<[String], any Error>) {
            screen?.willMove(toParent: nil)
            screen?.view.removeFromSuperview()
            screen?.removeFromParent()
            screen = nil
            done?(result)
            done = nil
        }
    }
}
