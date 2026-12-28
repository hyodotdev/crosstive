//! Every command and flag, declared once. Parsing, `--help`, the `schema`
//! command, and the docs flag tables all read this table.

use std::collections::BTreeMap;

use serde_json::{Map, Value, json};

use crate::output::Failure;

/// One command, named by the words typed after `crosstive`.
#[derive(Debug)]
pub struct Command {
    pub words: &'static [&'static str],
    pub summary: &'static str,
    pub positionals: &'static [Positional],
    pub flags: &'static [Flag],
}

/// An argument given by position.
#[derive(Debug)]
pub struct Positional {
    pub name: &'static str,
    pub help: &'static str,
    pub required: bool,
    /// Takes every remaining word.
    pub rest: bool,
}

#[derive(Debug)]
pub struct Flag {
    /// Name without the leading `--`, in kebab-case.
    pub name: &'static str,
    pub kind: FlagKind,
    pub help: &'static str,
    pub required: bool,
}

#[derive(Debug)]
pub enum FlagKind {
    /// Present or absent.
    Switch,
    /// One value. Empty `choices` accepts any text.
    Value {
        placeholder: &'static str,
        choices: &'static [&'static str],
    },
    /// May repeat; every value is kept.
    List {
        placeholder: &'static str,
        choices: &'static [&'static str],
    },
}

const fn switch(name: &'static str, help: &'static str) -> Flag {
    Flag {
        name,
        kind: FlagKind::Switch,
        help,
        required: false,
    }
}

const fn value(
    name: &'static str,
    placeholder: &'static str,
    choices: &'static [&'static str],
    help: &'static str,
) -> Flag {
    Flag {
        name,
        kind: FlagKind::Value {
            placeholder,
            choices,
        },
        help,
        required: false,
    }
}

const fn required(mut flag: Flag) -> Flag {
    flag.required = true;
    flag
}

const JSON: Flag = switch(
    "json",
    "Print one JSON object on stdout: `{ok, data}` or `{ok, error}`.",
);
const ROOT: Flag = value(
    "root",
    "dir",
    &[],
    "Project or repository directory. Default: the current directory.",
);
const YES: Flag = switch("yes", "Confirm the destructive part of the command.");

pub const PLATFORMS: &[&str] = &["android", "ios", "tvos", "web"];
/// Platforms whose installed apps can get new JavaScript.
pub const UPDATE_PLATFORMS: &[&str] = &["android", "ios", "tvos"];
pub const ANDROID_ABIS: &[&str] = &["arm64-v8a", "armeabi-v7a", "x86", "x86_64"];
pub const PACKAGE_MANAGERS: &[&str] = &["npm", "yarn", "pnpm", "bun"];
pub const TEMPLATES: &[&str] = &["default"];
pub const MODULE_KINDS: &[&str] = &["rust", "platform"];
pub const ROLES: &[&str] = &["app", "module-author"];

pub const COMMANDS: &[Command] = &[
    Command {
        words: &["create"],
        summary: "Create a React Native app with the Crosstive runtime.",
        positionals: &[Positional {
            name: "dir",
            help: "Directory to create the app in. Its name becomes the app name.",
            required: true,
            rest: false,
        }],
        flags: &[
            value(
                "template",
                "name",
                TEMPLATES,
                "App template. Default: `default`.",
            ),
            value(
                "package-manager",
                "name",
                PACKAGE_MANAGERS,
                "Package manager the next steps name. Default: the one that ran the CLI, else `npm`.",
            ),
            switch(
                "yes",
                "Write into a directory that is not empty; files the template names are replaced.",
            ),
            JSON,
        ],
    },
    Command {
        words: &["build"],
        summary: "Build the app for one platform from crosstive.json and the installed modules.",
        positionals: &[
            Positional {
                name: "platform",
                help: "`android`, `ios`, `tvos`, or `web`.",
                required: true,
                rest: false,
            },
            Positional {
                name: "arguments",
                help: "Arguments and flags for the tool that compiles: React Native's `build-android`, `build-ios`, or `bundle`, or `xcodebuild` for tvOS.",
                required: false,
                rest: true,
            },
        ],
        flags: &[
            switch(
                "no-compile",
                "Stop once the native project and its libraries are ready, for a build in Xcode or Android Studio.",
            ),
            switch(
                "check",
                "Write and compile nothing; exit 1 when a file of the native project would change.",
            ),
            switch("clean", "Delete the native directory first. Needs `--yes`."),
            YES,
            ROOT,
            JSON,
        ],
    },
    Command {
        words: &["run"],
        summary: "Build the app and start it on a simulator, emulator, or device.",
        positionals: &[
            Positional {
                name: "platform",
                help: "`android` or `ios`.",
                required: true,
                rest: false,
            },
            Positional {
                name: "arguments",
                help: "Arguments and flags for React Native's `run-ios` or `run-android`.",
                required: false,
                rest: true,
            },
        ],
        flags: &[ROOT, JSON],
    },
    Command {
        words: &["add"],
        summary: "Add official modules to the app at the version of its `crosstive`.",
        positionals: &[Positional {
            name: "modules",
            help: "Module names, such as `kv` or `@crosstive/kv`.",
            required: true,
            rest: true,
        }],
        flags: &[ROOT, JSON],
    },
    Command {
        words: &["updates", "key"],
        summary: "Make the key that signs the app's updates, and print its public half for crosstive.json.",
        positionals: &[],
        flags: &[ROOT, JSON],
    },
    Command {
        words: &["updates", "export"],
        summary: "Write a signed update of the app's JavaScript and images, for a web host.",
        positionals: &[Positional {
            name: "platforms",
            help: "`android`, `ios`, or `tvos`, one or more.",
            required: true,
            rest: true,
        }],
        flags: &[
            value(
                "channel",
                "name",
                &[],
                "The channel the update is for. Default: `updates.channel` in crosstive.json, else `production`.",
            ),
            value(
                "message",
                "text",
                &[],
                "What changed. The app gets it with the update.",
            ),
            value(
                "runtime",
                "id",
                &[],
                "Fail with `UPDATES_RUNTIME` unless the app's native code is still the one `updates runtime` named.",
            ),
            switch(
                "built-in",
                "Take the apps back to the JavaScript they were installed with.",
            ),
            value(
                "output",
                "dir",
                &[],
                "Directory to add the files to. Default: `build/updates`.",
            ),
            ROOT,
            JSON,
        ],
    },
    Command {
        words: &["updates", "runtime"],
        summary: "Name the app's native code, which an update has to fit.",
        positionals: &[Positional {
            name: "platform",
            help: "`android`, `ios`, or `tvos`.",
            required: true,
            rest: false,
        }],
        flags: &[ROOT, JSON],
    },
    Command {
        words: &["modules", "list"],
        summary: "List the installed Crosstive modules.",
        positionals: &[],
        flags: &[ROOT, JSON],
    },
    Command {
        words: &["module", "new"],
        summary: "Scaffold a module under modules/<name>/.",
        positionals: &[Positional {
            name: "name",
            help: "Module directory name in kebab-case, for example `secure-store`.",
            required: true,
            rest: false,
        }],
        flags: &[
            required(value(
                "kind",
                "kind",
                MODULE_KINDS,
                "`rust` implements the module once in Rust; `platform` implements it in Swift, Kotlin, and TypeScript for the web.",
            )),
            ROOT,
            JSON,
        ],
    },
    Command {
        words: &["generate"],
        summary: "Generate every module's bindings from its Rust spec.",
        positionals: &[],
        flags: &[
            switch(
                "check",
                "Write nothing; exit 1 when a generated file is out of date.",
            ),
            ROOT,
            JSON,
        ],
    },
    Command {
        words: &["build-rust"],
        summary: "Build the prebuilt libraries of every module implemented in Rust.",
        positionals: &[],
        flags: &[
            Flag {
                name: "module",
                kind: FlagKind::List {
                    placeholder: "name",
                    choices: &[],
                },
                help: "Build this module, such as `kv`. Repeat for more. Default: every module.",
                required: false,
            },
            Flag {
                name: "platform",
                kind: FlagKind::List {
                    placeholder: "id",
                    choices: PLATFORMS,
                },
                help: "Build for this platform. Repeat for more. Default: every platform.",
                required: false,
            },
            Flag {
                name: "android-abi",
                kind: FlagKind::List {
                    placeholder: "abi",
                    choices: ANDROID_ABIS,
                },
                help: "Build this Android ABI. Repeat for more. Default: every ABI.",
                required: false,
            },
            ROOT,
            JSON,
        ],
    },
    Command {
        words: &["doctor"],
        summary: "Check the local environment and the project.",
        positionals: &[],
        flags: &[ROOT, JSON],
    },
    Command {
        words: &["init"],
        summary: "Print a Markdown brief for an AI coding agent.",
        positionals: &[],
        flags: &[
            required(value("role", "role", ROLES, "Who the brief is for.")),
            JSON,
        ],
    },
    Command {
        words: &["schema"],
        summary: "Print the JSON Schema of a command's input, or of crosstive.json.",
        positionals: &[Positional {
            name: "command",
            help: "Command words, for example `modules list`, or `config` for crosstive.json. Default: everything.",
            required: false,
            rest: true,
        }],
        flags: &[JSON],
    },
];

/// The arguments of one run, checked against the command's declaration.
#[derive(Debug)]
pub struct Invocation {
    pub command: &'static Command,
    positionals: Vec<String>,
    switches: Vec<&'static str>,
    values: BTreeMap<&'static str, Vec<String>>,
}

impl Invocation {
    pub fn switch(&self, name: &str) -> bool {
        self.switches.contains(&name)
    }

    pub fn value(&self, name: &str) -> Option<&str> {
        self.values
            .get(name)
            .and_then(|list| list.last())
            .map(String::as_str)
    }

    pub fn list(&self, name: &str) -> &[String] {
        self.values.get(name).map_or(&[], Vec::as_slice)
    }

    pub fn positionals(&self) -> &[String] {
        &self.positionals
    }

    /// The directory `--root` names, or the current one.
    pub fn root(&self) -> std::path::PathBuf {
        self.value("root").unwrap_or(".").into()
    }
}

/// What the command line asks for.
#[derive(Debug)]
pub enum Request {
    Run(Invocation),
    /// `--help`, for one command or for all.
    Help(Option<&'static Command>),
    Version,
}

/// Finds the command whose words start `arguments`. The longest match wins.
pub fn find(arguments: &[String]) -> Option<&'static Command> {
    COMMANDS
        .iter()
        .filter(|command| {
            command.words.len() <= arguments.len()
                && command.words.iter().zip(arguments).all(|(a, b)| a == b)
        })
        .max_by_key(|command| command.words.len())
}

pub fn parse(arguments: &[String]) -> Result<Request, Failure> {
    let wants_help = arguments.iter().any(|a| a == "--help" || a == "-h");
    let Some(command) = find(arguments) else {
        return match arguments.first().map(String::as_str) {
            Some(group)
                if COMMANDS
                    .iter()
                    .any(|c| c.words.len() > 1 && c.words[0] == group) =>
            {
                if wants_help {
                    return Ok(Request::Help(None));
                }
                let words: Vec<&str> = COMMANDS
                    .iter()
                    .filter(|c| c.words[0] == group)
                    .map(|c| c.words[1])
                    .collect();
                Err(Failure::usage(format!(
                    "`{group}` needs a command after it: {}.\n\n{}",
                    words.join(", "),
                    usage()
                )))
            }
            None => Err(Failure::usage(usage())),
            Some("--help" | "-h") => Ok(Request::Help(None)),
            Some("--version" | "-V") => Ok(Request::Version),
            Some(other) => Err(Failure::usage(format!(
                "Unknown command `{other}`.\n\n{}",
                usage()
            ))),
        };
    };
    if wants_help {
        return Ok(Request::Help(Some(command)));
    }

    let mut invocation = Invocation {
        command,
        positionals: Vec::new(),
        switches: Vec::new(),
        values: BTreeMap::new(),
    };
    let mut rest = arguments[command.words.len()..].iter();
    while let Some(argument) = rest.next() {
        // Everything after `--` belongs to the tool the command starts.
        if argument == "--" {
            invocation.positionals.extend(rest.cloned());
            break;
        }
        let passes_through = matches!(command.words, ["build"] | ["run"]);
        let Some(name) = argument.strip_prefix("--") else {
            // A value such as `-Pkey=value` goes to the tool the command starts.
            if argument.len() > 1 && argument.starts_with('-') && !passes_through {
                return Err(fail(command, format!("Unknown flag `{argument}`.")));
            }
            invocation.positionals.push(argument.clone());
            continue;
        };
        // `--flag=value` and `--flag value` mean the same.
        let (name, inline) = match name.split_once('=') {
            Some((name, value)) => (name, Some(value.to_owned())),
            None => (name, None),
        };
        let Some(flag) = command.flags.iter().find(|flag| flag.name == name) else {
            // `build` and `run` hand a flag they do not know to the tool they start.
            if passes_through {
                invocation.positionals.push(argument.clone());
                continue;
            }
            return Err(fail(command, format!("Unknown flag `--{name}`.")));
        };
        match &flag.kind {
            FlagKind::Switch => {
                if inline.is_some() {
                    return Err(fail(command, format!("`--{name}` takes no value.")));
                }
                invocation.switches.push(flag.name);
            }
            FlagKind::Value { choices, .. } | FlagKind::List { choices, .. } => {
                // The next flag is not this one's value; `--root=--x` is.
                let value =
                    inline.or_else(|| rest.next().cloned().filter(|next| !next.starts_with("--")));
                let Some(value) = value else {
                    return Err(fail(command, format!("`--{name}` needs a value.")));
                };
                if !choices.is_empty() && !choices.contains(&value.as_str()) {
                    return Err(fail(
                        command,
                        format!(
                            "`--{name}` must be one of: {}. Got `{value}`.",
                            choices.join(", ")
                        ),
                    ));
                }
                let values = invocation.values.entry(flag.name).or_default();
                if !values.is_empty() && matches!(flag.kind, FlagKind::Value { .. }) {
                    return Err(fail(command, format!("`--{name}` is given twice.")));
                }
                values.push(value);
            }
        }
    }

    let takes_rest = command.positionals.last().is_some_and(|p| p.rest);
    if invocation.positionals.len() > command.positionals.len() && !takes_rest {
        let extra = &invocation.positionals[command.positionals.len()];
        return Err(fail(command, format!("Unexpected argument `{extra}`.")));
    }
    for (index, positional) in command.positionals.iter().enumerate() {
        if positional.required && invocation.positionals.len() <= index {
            return Err(fail(
                command,
                format!("`<{}>` is missing.", positional.name),
            ));
        }
    }
    for flag in command.flags {
        if flag.required && !invocation.values.contains_key(flag.name) {
            return Err(fail(command, format!("`--{}` is missing.", flag.name)));
        }
    }
    Ok(Request::Run(invocation))
}

fn fail(command: &Command, message: String) -> Failure {
    Failure::usage(format!("{message}\n\n{}", help(command)))
}

/// One line per command.
pub fn usage() -> String {
    let mut text = String::from("Usage: crosstive <command> [flags]\n\nCommands:\n");
    let width = COMMANDS
        .iter()
        .map(|c| synopsis(c).len())
        .max()
        .unwrap_or(0);
    for command in COMMANDS {
        text.push_str(&format!(
            "  {:width$}  {}\n",
            synopsis(command),
            command.summary
        ));
    }
    text.push_str(
        "\nEvery command takes --json and --help. `crosstive schema --json` describes every flag.\n",
    );
    text
}

/// `module new <name>`.
fn synopsis(command: &Command) -> String {
    let mut text = command.words.join(" ");
    for positional in command.positionals {
        let dots = if positional.rest { "..." } else { "" };
        text.push_str(&if positional.required {
            format!(" <{}>{dots}", positional.name)
        } else {
            format!(" [{}]{dots}", positional.name)
        });
    }
    text
}

/// The help text of one command.
pub fn help(command: &Command) -> String {
    let mut text = format!(
        "Usage: crosstive {} [flags]\n\n{}\n",
        synopsis(command),
        command.summary
    );
    if !command.positionals.is_empty() {
        text.push_str("\nArguments:\n");
        for positional in command.positionals {
            text.push_str(&format!("  <{}>  {}\n", positional.name, positional.help));
        }
    }
    text.push_str("\nFlags:\n");
    let labels: Vec<String> = command.flags.iter().map(flag_label).collect();
    let width = labels.iter().map(String::len).max().unwrap_or(0);
    for (flag, label) in command.flags.iter().zip(&labels) {
        let need = if flag.required { " Required." } else { "" };
        let values = match &flag.kind {
            FlagKind::Value { choices, .. } | FlagKind::List { choices, .. }
                if !choices.is_empty() =>
            {
                format!(" One of `{}`.", choices.join("`, `"))
            }
            _ => String::new(),
        };
        text.push_str(&format!("  {label:width$}  {}{values}{need}\n", flag.help));
    }
    text
}

fn flag_label(flag: &Flag) -> String {
    match &flag.kind {
        FlagKind::Switch => format!("--{}", flag.name),
        FlagKind::Value { placeholder, .. } => format!("--{} <{placeholder}>", flag.name),
        FlagKind::List { placeholder, .. } => format!("--{} <{placeholder}>...", flag.name),
    }
}

/// `package-manager` → `packageManager`.
fn camel(kebab: &str) -> String {
    let mut out = String::new();
    let mut upper = false;
    for c in kebab.chars() {
        if c == '-' {
            upper = true;
        } else if upper {
            out.push(c.to_ascii_uppercase());
            upper = false;
        } else {
            out.push(c);
        }
    }
    out
}

/// JSON Schema of one command's input. Keys are camelCase; `x-flag` and
/// `x-position` say how each is typed on the command line.
pub fn schema(command: &Command) -> Value {
    let mut properties = Map::new();
    let mut required_keys = Vec::new();
    for (index, positional) in command.positionals.iter().enumerate() {
        let mut property = if positional.rest {
            json!({ "type": "array", "items": { "type": "string" } })
        } else {
            json!({ "type": "string" })
        };
        property["description"] = positional.help.into();
        property["x-position"] = index.into();
        if positional.required {
            required_keys.push(positional.name.to_owned());
        }
        properties.insert(positional.name.to_owned(), property);
    }
    for flag in command.flags {
        let mut property = match &flag.kind {
            FlagKind::Switch => json!({ "type": "boolean", "default": false }),
            FlagKind::Value { choices, .. } => enumerated(choices),
            FlagKind::List { choices, .. } => {
                json!({ "type": "array", "items": enumerated(choices) })
            }
        };
        property["description"] = flag.help.into();
        property["x-flag"] = format!("--{}", flag.name).into();
        let key = camel(flag.name);
        if flag.required {
            required_keys.push(key.clone());
        }
        properties.insert(key, property);
    }
    json!({
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "title": format!("crosstive {}", command.words.join(" ")),
        "description": command.summary,
        "type": "object",
        "properties": properties,
        "required": required_keys,
        "additionalProperties": false,
    })
}

fn enumerated(choices: &[&str]) -> Value {
    if choices.is_empty() {
        json!({ "type": "string" })
    } else {
        json!({ "type": "string", "enum": choices })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn words(line: &str) -> Vec<String> {
        line.split_whitespace().map(str::to_owned).collect()
    }

    fn run(line: &str) -> Invocation {
        match parse(&words(line)) {
            Ok(Request::Run(invocation)) => invocation,
            other => panic!("`{line}` did not parse: {other:?}"),
        }
    }

    #[test]
    fn parses_switches_values_and_positionals() {
        let invocation = run("create my-app --package-manager=bun --yes");
        assert_eq!(invocation.command.words, ["create"]);
        assert_eq!(invocation.positionals(), ["my-app"]);
        assert_eq!(invocation.value("package-manager"), Some("bun"));
        assert!(invocation.switch("yes"));
        assert!(!invocation.switch("json"));
    }

    #[test]
    fn the_longest_command_wins_and_lists_repeat() {
        assert_eq!(run("modules list").command.words, ["modules", "list"]);
        let build = run("build-rust --platform ios --platform android");
        assert_eq!(build.list("platform"), ["ios", "android"]);
    }

    #[test]
    fn schema_takes_the_rest_of_the_line() {
        assert_eq!(
            run("schema modules list").positionals(),
            ["modules", "list"]
        );
    }

    #[test]
    fn rejects_what_the_table_does_not_declare() {
        for line in [
            "",
            "frobnicate",
            "modules",
            "create",
            "create a b",
            "create app --nope",
            "create app --package-manager cargo",
            "create app --template",
            "create app --yes=1",
            "create app -y",
            "doctor --root --json",
            "build",
            "doctor --root a --root b",
            "module new store",
            "init",
        ] {
            let failure = parse(&words(line)).expect_err(line);
            assert_eq!(failure.code, "INVALID_USAGE", "{line}");
            assert_eq!(failure.exit, 2, "{line}");
        }
    }

    #[test]
    fn help_and_version_are_not_errors() {
        assert!(matches!(parse(&words("--help")), Ok(Request::Help(None))));
        assert!(matches!(
            parse(&words("doctor --nope --help")),
            Ok(Request::Help(Some(_)))
        ));
        assert!(matches!(
            parse(&words("modules --help")),
            Ok(Request::Help(None))
        ));
        assert!(matches!(parse(&words("--version")), Ok(Request::Version)));
    }

    #[test]
    fn every_command_takes_json_and_has_unique_names() {
        for command in COMMANDS {
            assert!(command.flags.iter().any(|flag| flag.name == "json"));
            let mut names: Vec<_> = command.flags.iter().map(|flag| flag.name).collect();
            names.sort_unstable();
            names.dedup();
            assert_eq!(names.len(), command.flags.len());
        }
    }

    #[test]
    fn schema_describes_flags_in_camel_case() {
        let create = COMMANDS.iter().find(|c| c.words == ["create"]).unwrap();
        let schema = schema(create);
        assert_eq!(schema["required"], json!(["dir"]));
        assert_eq!(
            schema["properties"]["packageManager"]["x-flag"],
            "--package-manager"
        );
        assert_eq!(
            schema["properties"]["packageManager"]["enum"],
            json!(PACKAGE_MANAGERS)
        );
        assert_eq!(schema["properties"]["dir"]["x-position"], 0);
    }
}
