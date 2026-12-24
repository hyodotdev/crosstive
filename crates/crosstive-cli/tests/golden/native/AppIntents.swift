import AppIntents
import CrosstiveRuntime

/// Joins the intents of `crosstive.json` and the module that hands them to JavaScript.
enum AppIntentsSetup {
    static func start() {
        guard #available(iOS 16.0, *) else { return }
        let bridge = AppIntentBridge.shared
        bridge.lists = ["drinks", "sides"]
        bridge.refresh = { AppIntentPhrases.updateAppShortcutParameters() }
        bridge.donate = { name, values in
            switch name {
            case "OrderDrink": _ = try await OrderDrinkAppIntent(values).donate()
            case "OpenOrders": _ = try await OpenOrdersAppIntent(values).donate()
            default: return false
            }
            return true
        }
        bridge.forget = { name in
            let intents: [(name: String, type: any AppIntent.Type)] = [
                ("OrderDrink", OrderDrinkAppIntent.self),
                ("OpenOrders", OpenOrdersAppIntent.self),
            ]
            let chosen = intents.filter { name == nil || name == $0.name }
            for intent in chosen {
                _ = try await IntentDonationManager.shared.deleteDonations(
                    matching: .intentType(intent.type))
            }
            return !chosen.isEmpty
        }
    }
}

@available(iOS 16.0, *)
struct OrderDrinkAppIntent: AppIntent {
    static let title: LocalizedStringResource = "Order a \"drink\""
    static let description: IntentDescription? = IntentDescription("Orders a drink to your table.")
    static let openAppWhenRun = false
    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { .background }
    static var parameterSummary: some ParameterSummary { Summary("Order \(\.$cupsValue) of \(\.$drinkValue)") }

    @Parameter(title: "Drink", requestValueDialog: "Which drink?")
    var drinkValue: DrinksAppChoice

    @Parameter(title: "Side")
    var sideValue: SidesAppChoice?

    @Parameter(title: "Cups")
    var cupsValue: Double?

    @Parameter(title: "Note")
    var noteValue: String

    @Parameter(title: "To go")
    var toGoValue: Bool

    @Parameter(title: "Time")
    var atValue: Date?

    func perform() async throws -> some IntentResult & ReturnsValue<String> & ProvidesDialog {
        let values: [String: Json?] = [
            "drink": .string(drinkValue.id),
            "side": sideValue.map { .string($0.id) },
            "cups": cupsValue.map { .number($0) },
            "note": .string(noteValue),
            "toGo": .bool(toGoValue),
            "at": atValue.map { .number($0.timeIntervalSince1970 * 1000) },
        ]
        let answer = try await AppIntentBridge.shared.ask(
            "OrderDrink", values.compactMapValues { $0 }, false)
        return .result(value: answer, dialog: "\(answer)")
    }
}

@available(iOS 16.0, *)
extension OrderDrinkAppIntent {
    /// For what the user did in the app.
    init(_ values: AppIntentValues) throws {
        self.init()
        drinkValue = try DrinksAppChoice(choice: values.required("drink", values.choice("drink", of: "drinks")))
        sideValue = try values.choice("side", of: "sides").map { SidesAppChoice(choice: $0) }
        cupsValue = try values.number("cups")
        noteValue = try values.required("note", values.text("note"))
        toGoValue = try values.required("toGo", values.boolean("toGo"))
        atValue = try values.date("at")
    }
}

@available(iOS 16.0, *)
struct OpenOrdersAppIntent: AppIntent {
    static let title: LocalizedStringResource = "Open my orders"
    static let openAppWhenRun = true
    @available(iOS 26.0, *)
    static var supportedModes: IntentModes { .foreground }

    func perform() async throws -> some IntentResult {
        let values: [String: Json?] = [:]
        _ = try await AppIntentBridge.shared.ask(
            "OpenOrders", values.compactMapValues { $0 }, true)
        return .result()
    }
}

@available(iOS 16.0, *)
extension OpenOrdersAppIntent {
    /// For what the user did in the app.
    init(_ values: AppIntentValues) throws {
        self.init()
    }
}

/// What the user may choose from `drinks`.
@available(iOS 16.0, *)
struct DrinksAppChoice: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Drink"
    static let defaultQuery = DrinksAppQuery()

    let choice: AppIntentChoice
    var id: String { choice.id }
    var displayRepresentation: DisplayRepresentation {
        let subtitle = choice.subtitle.map { LocalizedStringResource("\($0)") }
        let image = choice.symbol.map { DisplayRepresentation.Image(systemName: $0) }
        guard #available(iOS 17.0, *) else {
            return DisplayRepresentation(title: "\(choice.title)", subtitle: subtitle, image: image)
        }
        return DisplayRepresentation(
            title: "\(choice.title)", subtitle: subtitle, image: image,
            synonyms: choice.synonyms.map { "\($0)" })
    }
}

@available(iOS 16.0, *)
struct DrinksAppQuery: EntityStringQuery {
    func entities(for identifiers: [String]) async throws -> [DrinksAppChoice] {
        try await suggestedEntities().filter { identifiers.contains($0.id) }
    }

    func entities(matching string: String) async throws -> [DrinksAppChoice] {
        try await suggestedEntities().filter { $0.choice.matches(string) }
    }

    func suggestedEntities() async throws -> [DrinksAppChoice] {
        AppIntentBridge.shared.choices("drinks").map { DrinksAppChoice(choice: $0) }
    }
}

/// What the user may choose from `sides`.
@available(iOS 16.0, *)
struct SidesAppChoice: AppEntity {
    static let typeDisplayRepresentation: TypeDisplayRepresentation = "Side"
    static let defaultQuery = SidesAppQuery()

    let choice: AppIntentChoice
    var id: String { choice.id }
    var displayRepresentation: DisplayRepresentation {
        let subtitle = choice.subtitle.map { LocalizedStringResource("\($0)") }
        let image = choice.symbol.map { DisplayRepresentation.Image(systemName: $0) }
        guard #available(iOS 17.0, *) else {
            return DisplayRepresentation(title: "\(choice.title)", subtitle: subtitle, image: image)
        }
        return DisplayRepresentation(
            title: "\(choice.title)", subtitle: subtitle, image: image,
            synonyms: choice.synonyms.map { "\($0)" })
    }
}

@available(iOS 16.0, *)
struct SidesAppQuery: EntityStringQuery {
    func entities(for identifiers: [String]) async throws -> [SidesAppChoice] {
        try await suggestedEntities().filter { identifiers.contains($0.id) }
    }

    func entities(matching string: String) async throws -> [SidesAppChoice] {
        try await suggestedEntities().filter { $0.choice.matches(string) }
    }

    func suggestedEntities() async throws -> [SidesAppChoice] {
        AppIntentBridge.shared.choices("sides").map { SidesAppChoice(choice: $0) }
    }
}

@available(iOS 16.0, *)
struct AppIntentPhrases: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: OrderDrinkAppIntent(),
            phrases: [
                "Order a drink with \(.applicationName)",
                "Order \(\.$drinkValue) with \(.applicationName)",
            ],
            shortTitle: "Order a \"drink\"", systemImageName: "cup.and.saucer")
    }
}
