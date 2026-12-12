//! `crosstive generate`: writes or checks every module's generated files.

use crosstive_codegen::workspace;
use serde_json::json;

use crate::cli::Invocation;
use crate::output::{Failure, Outcome};

pub fn run(invocation: &Invocation) -> Result<Outcome, Failure> {
    let root = invocation.root();
    let check = invocation.switch("check");
    let reports = workspace::run(&root, check)?;
    if reports.is_empty() {
        return Err(Failure::new(
            "NO_MODULES",
            format!("No module found under {}.", root.display()),
        ));
    }
    let errors: Vec<String> = reports
        .iter()
        .flat_map(|report| &report.errors)
        .map(ToString::to_string)
        .collect();
    if !errors.is_empty() {
        return Err(Failure::new("SPEC_INVALID", errors.join("\n")));
    }

    let mut text = String::new();
    let mut changes = Vec::new();
    for report in &reports {
        let module = &report.module.display;
        for drift in &report.drift {
            let (path, change) = (format!("{module}/{}", drift.path()), drift.fix());
            text.push_str(&if check {
                format!("{path} is {}.\n", drift.label())
            } else {
                format!("{path}: {change}\n")
            });
            changes.push(json!({ "path": path, "change": change }));
        }
    }
    let drifted = check && !changes.is_empty();
    text.push_str(&if drifted {
        "Generated files are out of date. Run `bun run generate`.\n".to_owned()
    } else {
        format!(
            "{} modules: generated files are {}.\n",
            reports.len(),
            if check { "current" } else { "up to date" }
        )
    });
    let data = json!({
        "modules": reports.iter().map(|report| report.module.display.as_str()).collect::<Vec<_>>(),
        "changes": changes,
    });
    Ok(Outcome::new(data, text).failed(drifted))
}
