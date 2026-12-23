import CrosstiveRuntime
import Foundation

/// The Swift implementation of the AppIntents module. The intents themselves
/// are in the app, where the build wrote them; `AppIntentBridge` joins them.
final class AppIntentsModule: AppIntentsSpec {
    private let desk = IntentDesk()

    /// Runs while the app launches, before iOS hands it an intent.
    init() {
        AppIntentBridge.shared.ask = { [desk] intent, values, opensApp in
            try await desk.ask(intent, values, opensApp: opensApp)
        }
        AppIntentBridge.shared.choices = ChoiceStore.choices
    }

    func isAvailable() -> Bool {
        if #available(iOS 16.0, *) { true } else { false }
    }

    func setChoices(list: String, choices: [IntentChoice]) async throws(AppIntentsError) {
        guard isAvailable() else { throw .unsupported }
        guard AppIntentBridge.shared.lists.contains(list) else { throw .notFound }
        var ids = Set<String>()
        for choice in choices {
            guard !choice.id.isEmpty, !choice.title.isEmpty else {
                throw .invalidInput(message: "A choice of `\(list)` has no `id` or no `title`.")
            }
            guard ids.insert(choice.id).inserted else {
                throw .invalidInput(message: "`\(list)` has two choices with the id \(choice.id).")
            }
        }
        ChoiceStore.set(choices, for: list)
        AppIntentBridge.shared.refresh()
    }

    func asked() -> AsyncStream<AskedIntent> { desk.asked.stream() }

    func answer(id: String, text: String) async { desk.end(id, .success(text)) }

    func refuse(id: String, reason: String) async {
        desk.end(id, .failure(AppIntentRefusal(reason)))
    }

    func donate(intent: String, values: [String: Json]?) async throws(AppIntentsError) {
        guard isAvailable() else { throw .unsupported }
        let isKnown: Bool
        do {
            isKnown = try await AppIntentBridge.shared.donate(
                intent, AppIntentValues(values ?? [:]))
        } catch let refusal as AppIntentRefusal {
            throw .invalidInput(message: refusal.reason)
        } catch {
            throw .failed(message: error.localizedDescription)
        }
        guard isKnown else { throw .notFound }
    }

    func forgetDonations(intent: String?) async throws(AppIntentsError) {
        guard isAvailable() else { throw .unsupported }
        let isKnown: Bool
        do {
            isKnown = try await AppIntentBridge.shared.forget(intent)
        } catch {
            throw .failed(message: error.localizedDescription)
        }
        guard isKnown else { throw .notFound }
    }
}

/// What the user may choose, kept for when the app is closed.
enum ChoiceStore {
    private static func key(_ list: String) -> String { "crosstive.app-intents.\(list)" }

    @Sendable static func choices(_ list: String) -> [AppIntentChoice] {
        UserDefaults.standard.data(forKey: key(list))
            .flatMap { try? JSONDecoder().decode([AppIntentChoice].self, from: $0) } ?? []
    }

    static func set(_ choices: [IntentChoice], for list: String) {
        let kept = choices.map {
            AppIntentChoice(
                id: $0.id, title: $0.title, subtitle: $0.subtitle, synonyms: $0.synonyms ?? [],
                symbol: $0.symbol)
        }
        UserDefaults.standard.set(try? JSONEncoder().encode(kept), forKey: key(list))
    }
}
