//! `crosstive run`: builds the app as `crosstive build` does up to the
//! compiler, then compiles and starts it with React Native's CLI.

use serde_json::json;

use crate::cli::Invocation;
use crate::commands::build;
use crate::output::{Failure, Outcome};

/// The platforms React Native's CLI builds and starts.
pub const PLATFORMS: &[&str] = &["android", "ios"];

pub fn run(invocation: &Invocation) -> Result<Outcome, Failure> {
    let root = invocation.root();
    let json = invocation.switch("json");
    let (platform, arguments) = build::platform(&root, "run", PLATFORMS, invocation.positionals())?;
    let cli = build::react_native_cli(&root)?;
    let changes = build::prepare(&root, platform, json)?;
    let mut start = vec![
        cli.as_str(),
        if platform == "ios" {
            "run-ios"
        } else {
            "run-android"
        },
    ];
    if platform == "android" {
        // React Native's CLI does not find it in the manifest of an app with `alternateIcons`.
        start.extend(["--main-activity", "MainActivity"]);
    }
    start.extend(arguments.iter().map(String::as_str));
    build::step(json, &root, "node", &start)?;
    Ok(Outcome::new(
        json!({
            "platform": platform,
            "changes": changes
                .iter()
                .map(|change| json!({ "path": change.path, "change": change.kind }))
                .collect::<Vec<_>>(),
        }),
        String::new(),
    ))
}
