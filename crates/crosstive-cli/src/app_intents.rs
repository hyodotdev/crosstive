//! The intents under `appIntents` in `crosstive.json`, as the Swift that Xcode
//! must find in the app itself. `@crosstive/app-intents` hands them to JavaScript.

use std::collections::BTreeSet;

use crate::config::{AppIntent, Config, IntentParameter, IntentParameterType};
use crate::project::InstalledModule;
use crate::widgets::swift_string;

const MODULE: &str = "@crosstive/app-intents";

/// The Swift file with the app's intents, in the app's folder.
pub const SWIFT_FILE: &str = "AppIntents.swift";

/// The app's intents, when the module that answers them is installed.
pub fn all<'a>(config: &'a Config, modules: &[InstalledModule]) -> &'a [AppIntent] {
    match modules.iter().any(|module| module.package == MODULE) {
        true => &config.app_intents,
        false => &[],
    }
}

/// What a phrase or a summary has between its braces: `drink` in `Order {drink}`.
pub fn slots(text: &str) -> Vec<&str> {
    text.split('{')
        .skip(1)
        .map(|rest| rest.split_once('}').map_or(rest, |(slot, _)| slot))
        .collect()
}

/// A Swift literal of `text` with its slots filled in.
fn interpolated(text: &str) -> String {
    let mut literal = swift_string(text);
    for slot in slots(text) {
        let value = match slot {
            "app" => "\\(.applicationName)".to_owned(),
            name => format!("\\(\\.${name}Value)"),
        };
        literal = literal.replace(&format!("{{{slot}}}"), &value);
    }
    literal
}

/// `drinks` as the start of a type's name: `Drinks`.
fn type_name(list: &str) -> String {
    let mut chars = list.chars();
    let first = chars.next().map(|c| c.to_ascii_uppercase());
    first.into_iter().chain(chars).collect()
}

fn swift_type(parameter: &IntentParameter) -> String {
    let name = match parameter.kind {
        IntentParameterType::Text => "String".to_owned(),
        IntentParameterType::Number => "Double".to_owned(),
        IntentParameterType::Boolean => "Bool".to_owned(),
        IntentParameterType::Date => "Date".to_owned(),
        IntentParameterType::Choice => format!("{}AppChoice", type_name(parameter.list())),
    };
    match parameter.optional {
        true => format!("{name}?"),
        false => name,
    }
}

/// The value of a parameter as JavaScript gets it.
fn json(parameter: &IntentParameter) -> String {
    let name = format!("{}Value", parameter.name);
    let json = |value: &str| match parameter.kind {
        IntentParameterType::Text => format!(".string({value})"),
        IntentParameterType::Number => format!(".number({value})"),
        IntentParameterType::Boolean => format!(".bool({value})"),
        IntentParameterType::Date => format!(".number({value}.timeIntervalSince1970 * 1000)"),
        IntentParameterType::Choice => format!(".string({value}.id)"),
    };
    match parameter.optional {
        true => format!("{name}.map {{ {} }}", json("$0")),
        false => json(&name),
    }
}

/// Reads a parameter from the values of a donation.
fn read(parameter: &IntentParameter) -> String {
    let name = &parameter.name;
    let read = match parameter.kind {
        IntentParameterType::Text => format!("values.text(\"{name}\")"),
        IntentParameterType::Number => format!("values.number(\"{name}\")"),
        IntentParameterType::Boolean => format!("values.boolean(\"{name}\")"),
        IntentParameterType::Date => format!("values.date(\"{name}\")"),
        IntentParameterType::Choice => {
            format!("values.choice(\"{name}\", of: \"{}\")", parameter.list())
        }
    };
    let choice = |value: &str| format!("{}AppChoice(choice: {value})", type_name(parameter.list()));
    let value = match (parameter.kind, parameter.optional) {
        (IntentParameterType::Choice, true) => format!("{read}.map {{ {} }}", choice("$0")),
        (IntentParameterType::Choice, false) => {
            choice(&format!("values.required(\"{name}\", {read})"))
        }
        (_, true) => read,
        (_, false) => format!("values.required(\"{name}\", {read})"),
    };
    format!("        {name}Value = try {value}\n")
}

fn intent(item: &AppIntent) -> String {
    let AppIntent { name, title, .. } = item;
    let description = item.description.as_ref().map_or(String::new(), |text| {
        format!(
            "    static let description: IntentDescription? = IntentDescription({})\n",
            swift_string(text)
        )
    });
    let mode = match item.opens_app {
        true => ".foreground",
        false => ".background",
    };
    let summary = item.summary.as_ref().map_or(String::new(), |text| {
        format!(
            "    static var parameterSummary: some ParameterSummary {{ Summary({}) }}\n",
            interpolated(text)
        )
    });
    let parameters: String = item
        .parameters
        .iter()
        .map(|parameter| {
            let question = parameter.question.as_ref().map_or(String::new(), |text| {
                format!(", requestValueDialog: {}", swift_string(text))
            });
            format!(
                "\n    @Parameter(title: {}{question})\n    var {}Value: {}\n",
                swift_string(&parameter.title),
                parameter.name,
                swift_type(parameter)
            )
        })
        .collect();
    let values = match item.parameters.is_empty() {
        true => "[:]".to_owned(),
        false => {
            let entries: String = item
                .parameters
                .iter()
                .map(|parameter| {
                    format!("            \"{}\": {},\n", parameter.name, json(parameter))
                })
                .collect();
            format!("[\n{entries}        ]")
        }
    };
    let opens = item.opens_app;
    let (result, end) = match opens {
        true => ("some IntentResult", "return .result()"),
        false => (
            "some IntentResult & ReturnsValue<String> & ProvidesDialog",
            "return .result(value: answer, dialog: \"\\(answer)\")",
        ),
    };
    let answer = if opens { "_" } else { "let answer" };
    let reads: String = item.parameters.iter().map(read).collect();
    format!(
        "
@available(iOS 16.0, *)
struct {name}AppIntent: AppIntent {{
    static let title: LocalizedStringResource = {title}
{description}    static let openAppWhenRun = {opens}
    @available(iOS 26.0, *)
    static var supportedModes: IntentModes {{ {mode} }}
{summary}{parameters}
    func perform() async throws -> {result} {{
        let values: [String: Json?] = {values}
        {answer} = try await AppIntentBridge.shared.ask(
            \"{name}\", values.compactMapValues {{ $0 }}, {opens})
        {end}
    }}
}}

@available(iOS 16.0, *)
extension {name}AppIntent {{
    /// For what the user did in the app.
    init(_ values: AppIntentValues) throws {{
        self.init()
{reads}    }}
}}
",
        title = swift_string(title),
    )
}

fn choice(list: &str, title: &str) -> String {
    format!(
        "
/// What the user may choose from `{list}`.
@available(iOS 16.0, *)
struct {name}AppChoice: AppEntity {{
    static let typeDisplayRepresentation: TypeDisplayRepresentation = {title}
    static let defaultQuery = {name}AppQuery()

    let choice: AppIntentChoice
    var id: String {{ choice.id }}
    var displayRepresentation: DisplayRepresentation {{
        let subtitle = choice.subtitle.map {{ LocalizedStringResource(\"\\($0)\") }}
        let image = choice.symbol.map {{ DisplayRepresentation.Image(systemName: $0) }}
        guard #available(iOS 17.0, *) else {{
            return DisplayRepresentation(title: \"\\(choice.title)\", subtitle: subtitle, image: image)
        }}
        return DisplayRepresentation(
            title: \"\\(choice.title)\", subtitle: subtitle, image: image,
            synonyms: choice.synonyms.map {{ \"\\($0)\" }})
    }}
}}

@available(iOS 16.0, *)
struct {name}AppQuery: EntityStringQuery {{
    func entities(for identifiers: [String]) async throws -> [{name}AppChoice] {{
        try await suggestedEntities().filter {{ identifiers.contains($0.id) }}
    }}

    func entities(matching string: String) async throws -> [{name}AppChoice] {{
        try await suggestedEntities().filter {{ $0.choice.matches(string) }}
    }}

    func suggestedEntities() async throws -> [{name}AppChoice] {{
        AppIntentBridge.shared.choices(\"{list}\").map {{ {name}AppChoice(choice: $0) }}
    }}
}}
",
        name = type_name(list),
        title = swift_string(title),
    )
}

pub fn swift(intents: &[AppIntent]) -> String {
    let parameters = || intents.iter().flat_map(|intent| &intent.parameters);
    let choices = || parameters().filter(|one| one.kind == IntentParameterType::Choice);
    let lists: BTreeSet<&str> = choices().map(|one| one.list()).collect();
    let names: Vec<String> = lists.iter().map(|list| format!("\"{list}\"")).collect();
    let donations: String = intents
        .iter()
        .map(|item| {
            format!(
                "            case \"{0}\": _ = try await {0}AppIntent(values).donate()\n",
                item.name
            )
        })
        .collect();
    let types: String = intents
        .iter()
        .map(|item| format!("                (\"{0}\", {0}AppIntent.self),\n", item.name))
        .collect();
    let spoken: Vec<&AppIntent> = intents
        .iter()
        .filter(|item| !item.phrases.is_empty())
        .collect();
    let refresh = match spoken.is_empty() {
        true => "",
        false => "        bridge.refresh = { AppIntentPhrases.updateAppShortcutParameters() }\n",
    };
    let bodies: String = intents.iter().map(intent).collect();
    let entities: String = lists
        .iter()
        .map(|list| {
            let first = choices().find(|one| one.list() == *list);
            choice(list, first.map_or(*list, |one| one.title.as_str()))
        })
        .collect();
    let shortcuts: String = spoken
        .iter()
        .map(|item| {
            let phrases: String = item
                .phrases
                .iter()
                .map(|phrase| format!("                {},\n", interpolated(phrase)))
                .collect();
            format!(
                "        AppShortcut(
            intent: {}AppIntent(),
            phrases: [
{phrases}            ],
            shortTitle: {}, systemImageName: {})
",
                item.name,
                swift_string(&item.title),
                swift_string(item.symbol.as_deref().unwrap_or("app"))
            )
        })
        .collect();
    let provider = match spoken.is_empty() {
        true => String::new(),
        false => format!(
            "
@available(iOS 16.0, *)
struct AppIntentPhrases: AppShortcutsProvider {{
    static var appShortcuts: [AppShortcut] {{
{shortcuts}    }}
}}
"
        ),
    };
    format!(
        "import AppIntents
import CrosstiveRuntime

/// Joins the intents of `crosstive.json` and the module that hands them to JavaScript.
enum AppIntentsSetup {{
    static func start() {{
        guard #available(iOS 16.0, *) else {{ return }}
        let bridge = AppIntentBridge.shared
        bridge.lists = [{lists}]
{refresh}        bridge.donate = {{ name, values in
            switch name {{
{donations}            default: return false
            }}
            return true
        }}
        bridge.forget = {{ name in
            let intents: [(name: String, type: any AppIntent.Type)] = [
{types}            ]
            let chosen = intents.filter {{ name == nil || name == $0.name }}
            for intent in chosen {{
                _ = try await IntentDonationManager.shared.deleteDonations(
                    matching: .intentType(intent.type))
            }}
            return !chosen.isEmpty
        }}
    }}
}}
{bodies}{entities}{provider}",
        lists = names.join(", ")
    )
}
