//! The `crosstive` command line tool.
//!
//! `cli` declares every command and flag; `commands` holds one module per
//! command. Conventions: `knowledge/internal/08-cli.md`.

mod app_intents;
mod cli;
mod commands;
mod config;
mod extension;
mod native;
mod native_project;
mod output;
mod project;
mod registry;
mod runtime_id;
mod semver;
mod suggest;
mod template;
mod widgets;

use std::io::{self, Write as _};
use std::process::ExitCode;

use cli::{Invocation, Request};
use output::{Failure, Outcome};

fn run(invocation: &Invocation) -> Result<Outcome, Failure> {
    match invocation.command.words {
        ["create"] => commands::create::run(invocation),
        ["build"] => commands::build::run(invocation),
        ["run"] => commands::run::run(invocation),
        ["add"] => commands::add::run(invocation),
        ["modules", "list"] => commands::modules::list(invocation),
        ["module", "new"] => commands::module_new::run(invocation),
        ["generate"] => commands::generate::run(invocation),
        ["build-rust"] => commands::build_rust::command(invocation),
        ["doctor"] => commands::doctor::run(invocation),
        ["init"] => commands::init::run(invocation),
        ["schema"] => commands::schema::run(invocation),
        ["updates", "key"] => commands::updates::key(invocation),
        ["updates", "export"] => commands::updates::export(invocation),
        ["updates", "runtime"] => commands::updates::runtime(invocation),
        other => unreachable!("`{}` is in the table without a handler", other.join(" ")),
    }
}

fn main() -> ExitCode {
    let (arguments, unreadable): (Vec<_>, Vec<_>) = std::env::args_os()
        .skip(1)
        .map(std::ffi::OsString::into_string)
        .partition(Result::is_ok);
    let arguments: Vec<String> = arguments.into_iter().flatten().collect();
    // Decided before parsing, so a usage error is also one JSON object.
    let json = arguments.iter().any(|argument| argument == "--json");
    let request = match unreadable.into_iter().find_map(Result::err) {
        Some(argument) => Err(Failure::usage(format!(
            "`{}` is not valid UTF-8.",
            argument.to_string_lossy()
        ))),
        None => cli::parse(&arguments),
    };
    let result = match request {
        Ok(Request::Run(invocation)) => run(&invocation),
        Ok(Request::Help(Some(command))) => {
            Ok(Outcome::new(cli::schema(command), cli::help(command)))
        }
        Ok(Request::Help(None)) => Ok(Outcome::new(serde_json::Value::Null, cli::usage())),
        Ok(Request::Version) => {
            let version = env!("CARGO_PKG_VERSION");
            Ok(Outcome::new(
                serde_json::json!({ "version": version }),
                format!("crosstive {version}\n"),
            ))
        }
        Err(failure) => Err(failure),
    };
    match result {
        Ok(outcome) => {
            print(&match json {
                true => format!("{}\n", outcome.envelope()),
                false => outcome.text.clone(),
            });
            ExitCode::from(outcome.exit_code())
        }
        Err(failure) => {
            if json {
                print(&format!("{}\n", failure.envelope()));
            } else {
                eprintln!("{}", failure.message.trim_end());
            }
            ExitCode::from(failure.exit)
        }
    }
}

/// Writes to stdout. A reader that has closed the pipe, such as `head`, has
/// what it wants.
fn print(text: &str) {
    let mut stdout = io::stdout().lock();
    let _ = stdout.write_all(text.as_bytes());
    let _ = stdout.flush();
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A command in the table with no arm in `run` would panic at run time.
    #[test]
    fn every_command_has_a_handler() {
        let source = include_str!("main.rs");
        for command in cli::COMMANDS {
            let pattern = format!(
                "[{}] =>",
                command
                    .words
                    .iter()
                    .map(|word| format!("{word:?}"))
                    .collect::<Vec<_>>()
                    .join(", ")
            );
            assert!(source.contains(&pattern), "{pattern}");
        }
    }
}
