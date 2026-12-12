//! `crosstive schema`: the JSON Schema of each command's input and of
//! `crosstive.json`. Reads no file and no network.

use serde_json::{Map, Value, json};

use crate::cli::{self, COMMANDS, Invocation};
use crate::commands::doctor;
use crate::config;
use crate::output::{self, Failure, Outcome};

/// Topic that names `crosstive.json` instead of a command.
const CONFIG: &str = "config";

pub fn run(invocation: &Invocation) -> Result<Outcome, Failure> {
    let topic = invocation.positionals();
    if topic.is_empty() {
        let commands: Map<String, Value> = COMMANDS
            .iter()
            .map(|command| (command.words.join(" "), cli::schema(command)))
            .collect();
        let text = format!(
            "{}\n`crosstive schema <command>` shows one command; `crosstive schema {CONFIG}` shows crosstive.json.\n",
            cli::usage()
        );
        let data = json!({
            "commands": commands,
            CONFIG: config::schema(),
            "exitCodes": output::EXIT_CODES
                .iter()
                .map(|(code, meaning)| json!({ "code": code, "meaning": meaning }))
                .collect::<Vec<_>>(),
            "errorCodes": output::ERROR_CODES
                .iter()
                .map(|(code, meaning)| json!({ "code": code, "meaning": meaning }))
                .collect::<Vec<_>>(),
            "findings": doctor::FINDINGS
                .iter()
                .map(|(id, level, prevents)| {
                    json!({ "id": id, "level": level.label(), "prevents": prevents })
                })
                .collect::<Vec<_>>(),
        });
        return Ok(Outcome::new(data, text));
    }
    if topic == [CONFIG] {
        let schema = config::schema();
        let text = pretty(&schema);
        return Ok(Outcome::new(schema, text));
    }
    match cli::find(topic) {
        Some(command) if command.words.len() == topic.len() => {
            Ok(Outcome::new(cli::schema(command), cli::help(command)))
        }
        _ => Err(Failure::usage(format!(
            "`{}` is not a command. Run `crosstive schema` for the list.",
            topic.join(" ")
        ))),
    }
}

fn pretty(value: &Value) -> String {
    let mut text = serde_json::to_string_pretty(value).expect("a schema serializes");
    text.push('\n');
    text
}
