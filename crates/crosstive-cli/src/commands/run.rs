//! `crosstive run`: builds the app as `crosstive build` does up to the
//! compiler, then compiles and starts it with React Native's CLI.

use std::path::PathBuf;
use std::process::Command;
use std::thread;
use std::time::Duration;

use serde_json::json;

use crate::cli::Invocation;
use crate::commands::build;
use crate::output::{Failure, Outcome};

/// React Native's CLI prints that it found no device or could not install the app, and ends
/// as if all went well. With this an error it prints ends it with 1, except those it goes on
/// after: Metro has no terminal to open in, or Android tells no users or opens no emulator.
const FAIL_ON_ERROR: &str = r#"import {stripVTControlCharacters as plain} from "node:util";const print = console.error;console.error = (...all) => {if (/^error (?!Cannot start|Failed to (check users|launch emulator))/.test(plain(String(all[0])))) process.exitCode = 1;print(...all)}"#;

/// The platforms React Native's CLI builds and starts.
pub const PLATFORMS: &[&str] = &["android", "ios"];

pub fn run(invocation: &Invocation) -> Result<Outcome, Failure> {
    let root = invocation.root();
    let json = invocation.switch("json");
    let (platform, arguments) = build::platform(&root, "run", PLATFORMS, invocation.positionals())?;
    let cli = build::react_native_cli(&root)?;
    let changes = build::prepare(&root, platform, json)?;
    let preload = build::NODE_PRELOAD.to_owned() + &FAIL_ON_ERROR.replace(' ', "%20");
    let mut start = vec![
        preload.as_str(),
        cli.as_str(),
        if platform == "ios" {
            "run-ios"
        } else {
            "run-android"
        },
    ];
    if platform == "android" {
        wait_for_devices();
        // React Native's CLI does not find it in the manifest of an app with `alternateIcons`.
        start.extend(["--main-activity", "MainActivity"]);
    }
    if build::is_release(arguments) {
        // The app carries its JavaScript, so Metro would only open a terminal.
        start.push("--no-packager");
    }
    start.extend(arguments.iter().map(String::as_str));
    build::react_native_step(json, &root, platform, &start)?;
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

/// Waits up to five seconds for a device when adb was not running: in its first moments it
/// lists none, and React Native's CLI asks once.
fn wait_for_devices() {
    let adb = std::env::var_os("ANDROID_HOME").map_or_else(
        || PathBuf::from("adb"),
        |sdk| PathBuf::from(sdk).join("platform-tools/adb"),
    );
    let ask = |what: &str| Command::new(&adb).arg(what).output().ok();
    let has_started = ask("start-server").is_some_and(|answer| !answer.stderr.is_empty());
    let is_there = || {
        ask("devices").is_none_or(|answer| {
            String::from_utf8_lossy(&answer.stdout)
                .lines()
                .any(|line| line.ends_with("\tdevice"))
        })
    };
    if has_started {
        for _ in 0..20 {
            if is_there() {
                return;
            }
            thread::sleep(Duration::from_millis(250));
        }
    }
}
