import CrosstiveRuntime
import UIKit

/// The Swift implementation of the QuickActions module.
final class QuickActionsModule: QuickActionsSpec {
    /// Keeps the action that started the app until JavaScript listens.
    private let chosenActions = Broadcast<ChosenAction>(waits: true)

    init() {
        DispatchQueue.main.async { [chosenActions] in
            _ = AppEvents.shared.onQuickAction { item in
                let data = item.userInfo as? [String: String]
                chosenActions.send(ChosenAction(id: item.type, data: data ?? [:]))
            }
        }
    }

    @MainActor
    func set(actions: [QuickAction]) async throws(QuickActionsError) {
        // Android takes none without them.
        for action in actions {
            if action.id.isEmpty { throw .invalidInput(message: "An `id` is empty.") }
            if action.title.isEmpty { throw .invalidInput(message: "A `title` is empty.") }
        }
        UIApplication.shared.shortcutItems = actions.map { action in
            UIApplicationShortcutItem(
                type: action.id, localizedTitle: action.title,
                localizedSubtitle: action.subtitle,
                icon: action.symbolIOS.map { UIApplicationShortcutIcon(systemImageName: $0) },
                userInfo: action.data as [String: any NSSecureCoding]?)
        }
    }

    func chosen() -> AsyncStream<ChosenAction> { chosenActions.stream() }
}
