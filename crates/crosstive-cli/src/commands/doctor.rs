//! `crosstive doctor`: repeatable checks of the local tools and the project.
//!
//! A check reports a finding only when the checkout proves it. A check that
//! cannot run here (a tool that is not installed, a directory that does not
//! exist) lands in `notCheckedLocally` instead of passing silently.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

use crosstive_codegen::{manifest, workspace};
use crosstive_ir::ModuleKind;
use serde_json::{Value, json};

use crate::cli::Invocation;
use crate::config::{self, Config, PackageManager};
use crate::native_project;
use crate::output::{Failure, Outcome};
use crate::project::{self, InstalledModule, RUNTIME_PACKAGE};
use crate::semver;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Level {
    Error,
    Warning,
}

impl Level {
    pub fn label(self) -> &'static str {
        match self {
            Level::Error => "error",
            Level::Warning => "warning",
        }
    }
}

/// Every finding ID, its level, and what goes wrong without the check. An ID
/// never changes meaning; retire one instead of reusing it.
pub const FINDINGS: &[(&str, Level, &str)] = &[
    (
        "env/node-version-unsupported",
        Level::Error,
        "Metro and the React Native CLI fail to start, or fail later with a syntax error.",
    ),
    (
        "env/xcode-version-unsupported",
        Level::Error,
        "`pod install` stops, or the iOS build fails in React Native's own sources.",
    ),
    (
        "env/cocoapods-version-unsupported",
        Level::Error,
        "`pod install` fails or writes a project that does not build.",
    ),
    (
        "env/jdk-version-unsupported",
        Level::Error,
        "Gradle cannot compile React Native's Android sources.",
    ),
    (
        "env/ndk-not-installed",
        Level::Warning,
        "The first Android build downloads the NDK, or fails when it cannot.",
    ),
    (
        "rn/new-architecture-disabled",
        Level::Error,
        "Crosstive modules are C++ TurboModules; with the New Architecture off they are never registered.",
    ),
    (
        "rn/react-native-duplicated",
        Level::Error,
        "The app stops at launch: a second React Native beside react-native-tvos registers no native components.",
    ),
    (
        "config/invalid",
        Level::Error,
        "`crosstive build` and `crosstive run` refuse to run.",
    ),
    (
        "native/config-drift",
        Level::Error,
        "The native project does not match `crosstive.json` and the installed modules, so the app builds with stale settings.",
    ),
    (
        "native/directory-unmanaged",
        Level::Warning,
        "A build refuses the directory, and `crosstive.json` changes never reach it.",
    ),
    (
        "modules/runtime-missing",
        Level::Error,
        "Every module fails to build: the runtime's headers and native libraries are absent.",
    ),
    (
        "modules/runtime-version-mismatch",
        Level::Error,
        "A module built against another runtime version fails to compile or misreads data at run time.",
    ),
    (
        "modules/ios-info-plist-key-missing",
        Level::Error,
        "iOS terminates the app when the module first uses the protected capability.",
    ),
    (
        "modules/android-permission-missing",
        Level::Error,
        "Android refuses the call the permission protects.",
    ),
    (
        "modules/android-value-missing",
        Level::Error,
        "`crosstive build android` refuses to run, and a hand-run Gradle build stops without saying where the value goes.",
    ),
    (
        "modules/font-missing",
        Level::Error,
        "Text in the font falls back to the system's, and an icon is an empty box.",
    ),
    (
        "modules/prebuilt-library-missing",
        Level::Error,
        "The app fails to link the module's Rust library.",
    ),
    (
        "generate/spec-invalid",
        Level::Error,
        "Nothing can be generated from the spec.",
    ),
    (
        "generate/drift",
        Level::Error,
        "The bindings in the repository are not what the spec says, so the published types and native code disagree.",
    ),
];

#[derive(Debug, Default)]
struct Finding {
    id: &'static str,
    file: Option<String>,
    line: Option<usize>,
    message: String,
    fix: String,
    expected: Option<String>,
    actual: Option<String>,
}

impl Finding {
    fn level(&self) -> Level {
        FINDINGS
            .iter()
            .find(|(id, _, _)| *id == self.id)
            .map(|(_, level, _)| *level)
            .expect("every finding ID is in the table")
    }

    fn to_json(&self) -> Value {
        let mut value = json!({
            "id": self.id,
            "level": self.level().label(),
            "message": self.message,
            "fix": self.fix,
        });
        let optional = [
            ("file", self.file.clone().map(Value::from)),
            ("line", self.line.map(Value::from)),
            ("expected", self.expected.clone().map(Value::from)),
            ("actual", self.actual.clone().map(Value::from)),
        ];
        for (key, field) in optional {
            if let Some(field) = field {
                value[key] = field;
            }
        }
        value
    }
}

#[derive(Debug, Default)]
struct Report {
    findings: Vec<Finding>,
    /// Finding ID and why its check could not run here.
    not_checked: Vec<(&'static str, String)>,
}

impl Report {
    fn skip(&mut self, id: &'static str, reason: impl Into<String>) {
        self.not_checked.push((id, reason.into()));
    }
}

/// Runs a tool and returns what it printed, or `None` when it is not
/// installed or fails. `java -version` prints to stderr.
fn tool_output(program: &str, arguments: &[&str]) -> Option<String> {
    let output = Command::new(program).args(arguments).output().ok()?;
    output.status.success().then(|| {
        format!(
            "{}{}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        )
    })
}

fn show(version: semver::Version) -> String {
    format!("{}.{}.{}", version.0, version.1, version.2)
}

/// The text between `start` and `end` after the first `anchor` in `text`.
fn after<'a>(text: &'a str, anchor: &str, start: &str, end: &str) -> Option<&'a str> {
    let rest = &text[text.find(anchor)? + anchor.len()..];
    let rest = &rest[rest.find(start)? + start.len()..];
    Some(&rest[..rest.find(end)?])
}

/// Line number of the first line of `text` that `matches`.
fn line_of(text: &str, matches: impl Fn(&str) -> bool) -> Option<usize> {
    text.lines().position(matches).map(|index| index + 1)
}

/// Compares the installed tools with what the installed React Native states.
fn check_environment(root: &Path, report: &mut Report) {
    let react_native = project::resolve(root, "react-native");
    let Some(react_native) = react_native else {
        for id in [
            "env/node-version-unsupported",
            "env/xcode-version-unsupported",
            "env/jdk-version-unsupported",
        ] {
            report.skip(
                id,
                "react-native is not installed, so its required version is unknown",
            );
        }
        check_cocoapods(root, report);
        check_ndk(root, report);
        return;
    };

    // Node: `engines.node` of the installed React Native.
    let id = "env/node-version-unsupported";
    let range = project::read_json(&react_native.join("package.json"))
        .and_then(|package| package["engines"]["node"].as_str().map(str::to_owned));
    match (
        range,
        tool_output("node", &["--version"]).and_then(|text| semver::parse(&text)),
    ) {
        (None, _) => report.skip(id, "react-native states no Node.js range"),
        (_, None) => report.skip(id, "node is not on PATH"),
        (Some(range), Some(version)) => match semver::satisfies(version, &range) {
            None => report.skip(id, format!("cannot read the range `{range}`")),
            Some(true) => {}
            Some(false) => report.findings.push(Finding {
                id,
                message: format!(
                    "Node.js {} is outside the range React Native supports.",
                    show(version)
                ),
                fix: format!("Install a Node.js version in `{range}`."),
                expected: Some(range),
                actual: Some(show(version)),
                ..Finding::default()
            }),
        },
    }

    // Xcode: the minimum React Native's CocoaPods scripts enforce, or Crosstive's.
    let id = "env/xcode-version-unsupported";
    let minimum = fs::read_to_string(react_native.join("scripts/cocoapods/helpers.rb"))
        .ok()
        .and_then(|text| {
            after(&text, "def self.min_xcode_version_supported", "'", "'").and_then(semver::parse)
        })
        .map(|minimum| minimum.max(XCODE_MINIMUM));
    let installed = cfg!(target_os = "macos")
        .then(|| tool_output("xcodebuild", &["-version"]))
        .flatten()
        .and_then(|text| semver::parse(&text));
    match (minimum, installed) {
        _ if !cfg!(target_os = "macos") => report.skip(id, "Xcode runs only on macOS"),
        (None, _) => report.skip(id, "react-native states no minimum Xcode version"),
        (_, None) => report.skip(id, "xcodebuild is not installed or has no Xcode selected"),
        (Some(minimum), Some(installed)) if installed < minimum => report.findings.push(Finding {
            id,
            message: format!(
                "Xcode {} is older than React Native and Crosstive support.",
                show(installed)
            ),
            fix: format!("Install Xcode {} or newer.", show(minimum)),
            expected: Some(format!(">={}", show(minimum))),
            actual: Some(show(installed)),
            ..Finding::default()
        }),
        _ => {}
    }

    // JDK: the toolchain React Native's Gradle plugin asks for.
    let id = "env/jdk-version-unsupported";
    let plugin = project::resolve(&react_native, "@react-native/gradle-plugin").map(|directory| {
        directory.join("react-native-gradle-plugin/src/main/kotlin/com/facebook/react/utils/JdkConfiguratorUtils.kt")
    });
    let required = plugin
        .and_then(|path| fs::read_to_string(path).ok())
        .and_then(|text| after(&text, "jvmToolchain", "(", ")").and_then(semver::parse));
    let installed = tool_output("java", &["-version"]).and_then(|text| semver::parse(&text));
    match (required, installed) {
        (None, _) => report.skip(id, "react-native's Gradle plugin states no JDK version"),
        (_, None) => report.skip(id, "java is not on PATH"),
        (Some(required), Some(installed)) if installed.0 < required.0 => {
            report.findings.push(Finding {
                id,
                message: format!(
                    "JDK {} is older than React Native builds with.",
                    installed.0
                ),
                fix: format!("Install JDK {} and put it first on PATH.", required.0),
                expected: Some(format!(">={}", required.0)),
                actual: Some(installed.0.to_string()),
                ..Finding::default()
            });
        }
        _ => {}
    }

    check_cocoapods(root, report);
    check_ndk(root, report);
}

/// The first Xcode with the iOS 26.4 SDK, which has every name the modules use without a check.
const XCODE_MINIMUM: semver::Version = (26, 4, 0);

/// CocoaPods versions React Native's app template accepts: 1.13 or newer,
/// except the two releases its `Gemfile` excludes.
const COCOAPODS_MINIMUM: semver::Version = (1, 13, 0);
const COCOAPODS_BROKEN: &[semver::Version] = &[(1, 15, 0), (1, 15, 1)];

fn check_cocoapods(root: &Path, report: &mut Report) {
    let id = "env/cocoapods-version-unsupported";
    if !cfg!(target_os = "macos") {
        return report.skip(id, "CocoaPods builds iOS apps, which needs macOS");
    }
    if !root.join("ios").is_dir() && !root.join("tvos").is_dir() {
        return report.skip(id, "the project has no ios/ or tvos/ directory");
    }
    let swiftpm = Config::load(root)
        .and_then(|config| native_project::package_manager(root, &config))
        .is_ok_and(|manager| manager == PackageManager::Swiftpm);
    if swiftpm {
        return report.skip(id, "the app builds with SwiftPM");
    }
    let Some(installed) = tool_output("pod", &["--version"]).and_then(|text| semver::parse(&text))
    else {
        return report.skip(id, "pod is not on PATH");
    };
    if installed < COCOAPODS_MINIMUM || COCOAPODS_BROKEN.contains(&installed) {
        report.findings.push(Finding {
            id,
            message: format!(
                "CocoaPods {} is a version React Native does not build with.",
                show(installed)
            ),
            fix: "Install the newest CocoaPods: `gem install cocoapods`.".into(),
            expected: Some(">=1.13.0, not 1.15.0 or 1.15.1".into()),
            actual: Some(show(installed)),
            ..Finding::default()
        });
    }
}

fn check_ndk(root: &Path, report: &mut Report) {
    let id = "env/ndk-not-installed";
    let file = "android/build.gradle";
    let Ok(text) = fs::read_to_string(root.join(file)) else {
        return report.skip(id, "the project has no android/build.gradle");
    };
    let Some(version) = after(&text, "ndkVersion", "\"", "\"") else {
        return report.skip(id, "android/build.gradle names no ndkVersion");
    };
    let sdk = ["ANDROID_HOME", "ANDROID_SDK_ROOT"]
        .iter()
        .find_map(std::env::var_os)
        .map(PathBuf::from);
    let Some(sdk) = sdk.filter(|sdk| sdk.is_dir()) else {
        return report.skip(id, "ANDROID_HOME is not set to an Android SDK");
    };
    if !sdk.join("ndk").join(version).is_dir() {
        report.findings.push(Finding {
            id,
            file: Some(file.into()),
            line: line_of(&text, |line| line.contains("ndkVersion")),
            message: format!("NDK {version} is not installed in the Android SDK."),
            fix: format!(
                "Install it: `sdkmanager \"ndk;{version}\"`. Gradle also installs it during a build when the SDK licenses are accepted."
            ),
            expected: Some(version.into()),
            ..Finding::default()
        });
    }
}

/// The `Info.plist` of each app target under `ios/`, as project-relative
/// path and text.
fn app_info_plists(root: &Path) -> Vec<(String, String)> {
    let Ok(entries) = fs::read_dir(root.join("ios")) else {
        return Vec::new();
    };
    let mut plists: Vec<(String, String)> = entries
        .filter_map(Result::ok)
        .filter(|entry| entry.file_name() != "Pods" && entry.file_name() != "build")
        .filter_map(|entry| {
            let text = fs::read_to_string(entry.path().join("Info.plist")).ok()?;
            Some((
                format!("ios/{}/Info.plist", entry.file_name().to_string_lossy()),
                text,
            ))
        })
        .collect();
    plists.sort();
    plists
}

fn check_new_architecture(root: &Path, report: &mut Report) {
    let id = "rn/new-architecture-disabled";
    let fix = "Crosstive needs the New Architecture. Remove the setting; it is on by default.";
    let gradle = "android/gradle.properties";
    let plists = app_info_plists(root);
    let properties = fs::read_to_string(root.join(gradle)).ok();
    if properties.is_none() && plists.is_empty() {
        return report.skip(id, "the project has no ios/ or android/ directory");
    }
    if let Some(text) = properties {
        let disabled = |line: &str| line.replace(' ', "") == "newArchEnabled=false";
        if let Some(line) = line_of(&text, disabled) {
            report.findings.push(Finding {
                id,
                file: Some(gradle.into()),
                line: Some(line),
                message: "`newArchEnabled=false` turns the New Architecture off on Android.".into(),
                fix: fix.into(),
                ..Finding::default()
            });
        }
    }
    for (file, text) in plists {
        let lines: Vec<&str> = text.lines().collect();
        let key = lines
            .iter()
            .position(|line| line.contains("<key>RCTNewArchEnabled</key>"));
        if let Some(key) = key
            && lines
                .get(key + 1)
                .is_some_and(|next| next.contains("<false/>"))
        {
            report.findings.push(Finding {
                id,
                file: Some(file),
                line: Some(key + 2),
                message:
                    "`RCTNewArchEnabled` is false, which turns the New Architecture off on iOS."
                        .into(),
                fix: fix.into(),
                ..Finding::default()
            });
        }
    }
}

/// react-native-tvos's own packages ask for `react-native`, and without an
/// override npm installs React Native itself for them.
fn check_single_react_native(root: &Path, report: &mut Report) {
    let id = "rn/react-native-duplicated";
    let Some(installed) = project::resolve(root, "react-native") else {
        return report.skip(id, "react-native is not installed");
    };
    let Some(fork) = project::read_json(&installed.join("package.json")) else {
        return report.skip(id, "react-native's package.json could not be read");
    };
    let Some(dependencies) = fork["dependencies"].as_object() else {
        return;
    };
    if fork["name"] != "react-native-tvos" {
        return;
    }
    let pulled_in = dependencies.keys().find(|package| {
        project::resolve(&installed, package)
            .and_then(|directory| project::resolve(&directory, "react-native"))
            .and_then(|second| project::read_json(&second.join("package.json")))
            .is_some_and(|second| second["name"] == "react-native")
    });
    let Some(package) = pulled_in else {
        return;
    };
    let spec = project::read_json(&root.join("package.json"))
        .and_then(|app| {
            app["dependencies"]["react-native"]
                .as_str()
                .map(str::to_owned)
        })
        .unwrap_or_else(|| "npm:react-native-tvos@<version>".into());
    report.findings.push(Finding {
        id,
        file: Some("package.json".into()),
        message: format!(
            "{package} installed React Native beside react-native-tvos, so the app loads two."
        ),
        fix: format!(
            "Add `\"overrides\": {{ \"react-native\": \"{spec}\" }}` to package.json (`resolutions` for Yarn), then reinstall dependencies."
        ),
        ..Finding::default()
    });
}

const UNREADABLE: &str = "crosstive.json or the installed modules could not be read";
const FIX_CONFIG: &str = "Fix the value. `crosstive schema config` prints every key and its rule.";

/// Reads `crosstive.json`. `None` when the app has none or it is invalid.
fn check_config(root: &Path, report: &mut Report) -> Option<Config> {
    let text = fs::read_to_string(root.join(config::FILE)).ok()?;
    match Config::parse(&text, config::environment) {
        Ok(config) => Some(config),
        Err(problem) => {
            report.findings.push(Finding {
                id: "config/invalid",
                file: Some(config::FILE.into()),
                line: problem.line,
                message: problem.message,
                fix: FIX_CONFIG.into(),
                ..Finding::default()
            });
            None
        }
    }
}

fn check_native(
    root: &Path,
    config: Option<&Config>,
    modules: Option<&[InstalledModule]>,
    report: &mut Report,
) {
    let id = "native/config-drift";
    let (Some(config), Some(modules)) = (config, modules) else {
        let reason = if root.join(config::FILE).is_file() {
            UNREADABLE
        } else {
            "the project has no crosstive.json; its native projects are maintained by hand"
        };
        return report.skip(id, reason);
    };
    for platform in native_project::app_platforms(root) {
        let directory = root.join(platform);
        let rendered = native_project::render(root, config, modules, platform);
        if let Err(failure) = &rendered
            && failure.code == "CONFIG_INVALID"
        {
            // Every platform stops at the same value.
            if !report.findings.iter().any(|f| f.message == failure.message) {
                // A file in the app's own folder can stop a build as well.
                let own = format!("native/{platform}/");
                let (file, fix, why) = if failure.message.starts_with(&own) {
                    (
                        own.as_str(),
                        "Move the file out of the folder.",
                        "native/ has a file that no build can use",
                    )
                } else {
                    (
                        config::FILE,
                        FIX_CONFIG,
                        "crosstive.json has a value that no build can use",
                    )
                };
                report.findings.push(Finding {
                    id: "config/invalid",
                    file: Some(file.into()),
                    message: failure.message.clone(),
                    fix: fix.into(),
                    ..Finding::default()
                });
                report.skip(id, why);
            }
            continue;
        }
        if !directory.exists() {
            report.skip(
                id,
                format!("{platform}/ does not exist yet; the first build creates it"),
            );
            continue;
        }
        if !directory.join(native_project::RECORD).is_file() {
            report.findings.push(Finding {
                id: "native/directory-unmanaged",
                file: Some(format!("{platform}/")),
                message: format!(
                    "{platform}/ was not created by Crosstive, so crosstive.json does not reach it."
                ),
                fix: format!(
                    "Keep maintaining it by hand, or replace it: `npx crosstive build {platform} --no-compile --clean --yes`."
                ),
                ..Finding::default()
            });
            continue;
        }
        let changes = rendered.and_then(|files| native_project::plan(root, platform, &files));
        match changes {
            // A missing Info.plist key is its own finding.
            Err(failure) => report.skip(id, format!("{platform}: {}", failure.message)),
            Ok(changes) if changes.is_empty() => {}
            Ok(changes) => {
                let listed: Vec<&str> = changes.iter().take(5).map(|c| c.path.as_str()).collect();
                let more = match changes.len() - listed.len() {
                    0 => String::new(),
                    more => format!(" and {more} more"),
                };
                report.findings.push(Finding {
                    id,
                    file: Some(changes[0].path.clone()),
                    message: format!(
                        "{platform}/ differs from crosstive.json and the installed modules: {}{more}.",
                        listed.join(", ")
                    ),
                    fix: format!("Build the app again: `npx crosstive build {platform}`."),
                    ..Finding::default()
                });
            }
        }
    }
}

fn check_modules(
    root: &Path,
    config: Option<&Config>,
    modules: &[InstalledModule],
    report: &mut Report,
) {
    // The runtime every module links.
    let installed = |package: &str| {
        project::resolve(root, package)
            .and_then(|directory| project::read_json(&directory.join("package.json")))
    };
    let text = |value: &Value| value.as_str().map(str::to_owned);
    let runtime = installed(RUNTIME_PACKAGE).and_then(|package| text(&package["version"]));
    // Another app of a monorepo may have one that this app does not use.
    let used = project::dependencies(root).unwrap_or_default();
    for name in ["router", "ui"] {
        if !used.contains(&format!("@crosstive/{name}")) {
            continue;
        }
        let Some(library) = installed(&format!("@crosstive/{name}")) else {
            continue;
        };
        // One released before it named its runtime has the runtime's version.
        let needs = text(&library["peerDependencies"][RUNTIME_PACKAGE])
            .or_else(|| text(&library["version"]));
        if let (Some(version), Some(needs)) = (&runtime, needs)
            && needs != *version
        {
            report.findings.push(Finding {
                id: "modules/runtime-version-mismatch",
                file: Some("package.json".into()),
                message: format!(
                    "@crosstive/{name} {} needs crosstive {needs}; {version} is installed.",
                    library["version"].as_str().unwrap_or_default()
                ),
                fix: format!(
                    "Run `npx crosstive add {name}`: it takes the @crosstive/{name} built for crosstive {version}."
                ),
                expected: Some(needs),
                actual: Some(version.clone()),
                ..Finding::default()
            });
        }
    }
    // Without a config the project is kept by hand. One that cannot be read
    // says nothing about that, so what depends on it waits.
    let unreadable = config.is_none() && root.join(config::FILE).is_file();
    if config.is_none() && !unreadable {
        check_fonts(root, report);
    }
    if modules.is_empty() {
        return;
    }
    let declared = project::dependencies(root)
        .is_ok_and(|names| names.iter().any(|name| name == RUNTIME_PACKAGE));
    match (&runtime, declared) {
        (Some(version), true) => {
            for module in modules {
                let id = "modules/runtime-version-mismatch";
                let Some(range) = &module.runtime_range else {
                    report.skip(
                        id,
                        format!("{} declares no `crosstive` peer dependency", module.package),
                    );
                    continue;
                };
                // A module names one exact version, which may be a pre-release.
                let matches = if range.starts_with(|c: char| c.is_ascii_digit()) {
                    Some(range == version)
                } else {
                    semver::parse(version).and_then(|v| semver::satisfies(v, range))
                };
                match matches {
                    None => report.skip(
                        id,
                        format!("cannot compare `{version}` with `{range}` ({})", module.package),
                    ),
                    Some(true) => {}
                    Some(false) => report.findings.push(Finding {
                        id,
                        file: Some("package.json".into()),
                        message: format!(
                            "{} {} needs crosstive {range}; {version} is installed.",
                            module.package, module.version
                        ),
                        fix: format!(
                            "Run `npx crosstive add {}`: it takes the version of the module built for crosstive {version}.",
                            module.package.trim_start_matches("@crosstive/")
                        ),
                        expected: Some(range.clone()),
                        actual: Some(version.clone()),
                        ..Finding::default()
                    }),
                }
            }
        }
        _ => report.findings.push(Finding {
            id: "modules/runtime-missing",
            file: Some("package.json".into()),
            message: format!(
                "{} is installed but `crosstive` is not a dependency of the app.",
                modules[0].package
            ),
            fix: "Add it: `npm install crosstive`.".into(),
            ..Finding::default()
        }),
    }

    check_libraries(root, modules, report);
    if unreadable {
        for id in [
            "modules/font-missing",
            "modules/ios-info-plist-key-missing",
            "modules/android-value-missing",
            "modules/android-permission-missing",
        ] {
            report.skip(id, UNREADABLE);
        }
        return;
    }

    // Info.plist keys: crosstive.json when a build writes ios/, else the plist.
    let id = "modules/ios-info-plist-key-missing";
    let plists = app_info_plists(root);
    for (key, package) in native_project::required_info_plist_keys(modules) {
        let message = format!("{package} needs `{key}` in Info.plist.");
        if let Some(config) = config {
            if !config
                .ios
                .info_plist
                .get(&key)
                .is_some_and(|value| value.is_string())
            {
                report.findings.push(Finding {
                    id,
                    file: Some(config::FILE.into()),
                    message,
                    fix: format!(
                        "Add `{key}` under `ios.infoPlist` in crosstive.json with the text iOS shows the user, then build the app again."
                    ),
                    ..Finding::default()
                });
            }
        } else if plists.is_empty() {
            report.skip(
                id,
                format!("the project has no ios/ app target to read `{key}` from"),
            );
        } else if !plists
            .iter()
            .any(|(_, text)| text.contains(&format!("<key>{key}</key>")))
        {
            let file = &plists[0].0;
            report.findings.push(Finding {
                id,
                file: Some(file.clone()),
                message,
                fix: format!("Add `{key}` to {file} with the text iOS shows the user."),
                ..Finding::default()
            });
        }
    }

    // Values a module's manifest reads, such as an SDK's app key.
    let id = "modules/android-value-missing";
    for module in modules {
        for name in &module.declaration.android.values {
            match config {
                Some(config) if !config.android.values.contains_key(name) => {
                    report.findings.push(Finding {
                        id,
                        file: Some(config::FILE.into()),
                        message: format!("{} needs the value `{name}`.", module.package),
                        fix: format!(
                            "Add `{name}` under `android.values` in crosstive.json, then build the app again."
                        ),
                        ..Finding::default()
                    });
                }
                Some(_) => {}
                None => report.skip(
                    id,
                    format!("the project has no crosstive.json to read `{name}` from"),
                ),
            }
        }
    }

    // Android permissions: the app's manifest or the module's own.
    let id = "modules/android-permission-missing";
    // A build writes the permissions, but refuses to run while a key is missing.
    let keys_missing = config.is_some()
        && report
            .findings
            .iter()
            .any(|finding| finding.id == "modules/ios-info-plist-key-missing");
    let app_manifest = "android/app/src/main/AndroidManifest.xml";
    let app = fs::read_to_string(root.join(app_manifest)).ok();
    for module in modules {
        let own = fs::read_to_string(module.directory.join("android/AndroidManifest.xml"))
            .unwrap_or_default();
        for permission in module.required_on("android") {
            let quoted = format!("\"{permission}\"");
            if own.contains(&quoted) {
                continue;
            }
            match &app {
                None => report.skip(
                    id,
                    format!("the project has no {app_manifest} to read `{permission}` from"),
                ),
                Some(app) if app.contains(&quoted) => {}
                Some(_) => report.findings.push(Finding {
                    id,
                    file: Some(app_manifest.into()),
                    message: format!("{} needs the permission `{permission}`.", module.package),
                    fix: if keys_missing {
                        "Build the app again once the `ios.infoPlist` keys above are set."
                            .into()
                    } else if config.is_some() {
                        "Build the app again: `npx crosstive build android`.".into()
                    } else {
                        format!(
                            "Add `<uses-permission android:name=\"{permission}\" />` to {app_manifest}."
                        )
                    },
                    ..Finding::default()
                }),
            }
        }
    }
}

/// Prebuilt Rust libraries, for the architectures the app builds.
fn check_libraries(root: &Path, modules: &[InstalledModule], report: &mut Report) {
    let id = "modules/prebuilt-library-missing";
    let abis: Option<Vec<String>> = fs::read_to_string(root.join("android/gradle.properties"))
        .ok()
        .and_then(|text| {
            text.lines()
                .find_map(|line| line.trim().strip_prefix("reactNativeArchitectures="))
                .map(|list| list.split(',').map(|abi| abi.trim().to_owned()).collect())
        });
    for module in modules {
        if module.ir.kind != ModuleKind::Rust {
            continue;
        }
        let targets = |platform: &str| module.ir.platforms.iter().any(|id| id == platform);
        let mut expected = Vec::new();
        if targets("ios") || targets("tvos") {
            expected.push(manifest::rust_xcframework(&module.ir));
        }
        if targets("android") {
            match &abis {
                Some(abis) => expected.extend(
                    abis.iter()
                        .map(|abi| manifest::rust_android_library(&module.ir, abi)),
                ),
                None => report.skip(
                    id,
                    format!(
                        "android/gradle.properties names no `reactNativeArchitectures`, so the Android libraries {} needs are unknown",
                        module.package
                    ),
                ),
            }
        }
        for library in expected {
            if !module.directory.join(&library).exists() {
                report.findings.push(Finding {
                    id,
                    file: Some(format!("node_modules/{}/{library}", module.package)),
                    message: format!(
                        "{} {} does not contain its prebuilt library {library}.",
                        module.package, module.version
                    ),
                    fix: format!(
                        "Reinstall {}. In its own repository, build it with `crosstive build-rust`.",
                        module.package
                    ),
                    ..Finding::default()
                });
            }
        }
    }
}

/// Fonts that packages bring, in native projects the app keeps by hand. A build
/// adds them to its own.
fn check_fonts(root: &Path, report: &mut Report) {
    let id = "modules/font-missing";
    let plists = app_info_plists(root);
    let assets = "android/app/src/main/assets/fonts";
    // `resolve` follows links, so the packages are under the real root.
    let real_root = fs::canonicalize(root).unwrap_or_else(|_| root.into());
    for font in project::package_fonts(root).unwrap_or_default() {
        let path = Path::new(&font);
        let font = path
            .strip_prefix(&real_root)
            .unwrap_or(path)
            .display()
            .to_string();
        let name = config::file_name(&font).to_owned();
        if let Some((file, _)) = plists.first()
            && !plists
                .iter()
                .any(|(_, text)| text.contains(&format!("<string>{name}</string>")))
        {
            report.findings.push(Finding {
                id,
                file: Some(file.clone()),
                message: format!("The iOS app does not have the font {name}."),
                fix: format!(
                    "Add {font} to the app target in Xcode, and `{name}` to the list `UIAppFonts` in {file}."
                ),
                ..Finding::default()
            });
        }
        if root.join("android/app").is_dir() && !root.join(assets).join(&name).is_file() {
            report.findings.push(Finding {
                id,
                file: Some(format!("{assets}/{name}")),
                message: format!("The Android app does not have the font {name}."),
                fix: format!("Copy {font} to {assets}/."),
                ..Finding::default()
            });
        }
    }
}

/// Checks the module specs of a repository that holds modules.
fn check_generate(root: &Path, report: &mut Report) -> Result<(), Failure> {
    for module in workspace::run(root, true)? {
        let display = &module.module.display;
        for error in &module.errors {
            report.findings.push(Finding {
                id: "generate/spec-invalid",
                file: Some(error.file.clone()),
                line: Some(error.line),
                message: error.message.clone(),
                fix: error
                    .help
                    .clone()
                    .unwrap_or_else(|| "Fix the spec, then run `bun run generate`.".into()),
                ..Finding::default()
            });
        }
        if let Some(first) = module.drift.first() {
            report.findings.push(Finding {
                id: "generate/drift",
                file: Some(format!("{display}/{}", first.path())),
                message: format!(
                    "{display}: {} generated files differ from the spec; {} is {}.",
                    module.drift.len(),
                    first.path(),
                    first.label()
                ),
                fix: "Run `bun run generate` and commit the result.".into(),
                ..Finding::default()
            });
        }
    }
    Ok(())
}

pub fn run(invocation: &Invocation) -> Result<Outcome, Failure> {
    let root = invocation.root();
    if !root.is_dir() {
        return Err(Failure::usage(format!(
            "{} is not a directory.",
            root.display()
        )));
    }
    let mut report = Report::default();

    let is_app = root.join("package.json").is_file()
        && (root.join(config::FILE).is_file() || project::resolve(&root, "react-native").is_some());
    if is_app {
        // Nothing below means anything without a readable package.json.
        project::dependencies(&root)?;
        check_environment(&root, &mut report);
        check_new_architecture(&root, &mut report);
        check_single_react_native(&root, &mut report);
        let config = check_config(&root, &mut report);
        let modules = match project::installed_modules(&root) {
            Ok(modules) => Some(modules),
            Err(failure) => {
                for (id, _, _) in FINDINGS
                    .iter()
                    .filter(|(id, _, _)| id.starts_with("modules/"))
                {
                    report.skip(id, failure.message.clone());
                }
                None
            }
        };
        check_native(&root, config.as_ref(), modules.as_deref(), &mut report);
        if let Some(modules) = &modules {
            check_modules(&root, config.as_ref(), modules, &mut report);
        }
    }
    let has_specs = !workspace::discover(&root)?.is_empty();
    if has_specs {
        check_generate(&root, &mut report)?;
    }
    if !is_app && !has_specs {
        return Err(Failure::new(
            "NO_PROJECT",
            format!(
                "{} is neither a React Native app nor a repository with modules/.",
                root.display()
            ),
        ));
    }

    let count = |level: Level| {
        report
            .findings
            .iter()
            .filter(|finding| finding.level() == level)
            .count()
    };
    let (errors, warnings) = (count(Level::Error), count(Level::Warning));
    let mut text = String::new();
    for finding in &report.findings {
        let place = match (&finding.file, finding.line) {
            (Some(file), Some(line)) => format!(" {file}:{line}"),
            (Some(file), None) => format!(" {file}"),
            _ => String::new(),
        };
        text.push_str(&format!(
            "{} {}{place}\n  {}\n  Fix: {}\n",
            finding.level().label(),
            finding.id,
            finding.message,
            finding.fix
        ));
    }
    if !report.not_checked.is_empty() {
        text.push_str("Not checked here:\n");
        // One cause often stops many checks, so it is said once.
        let mut reasons: Vec<&String> = Vec::new();
        for (_, reason) in &report.not_checked {
            if !reasons.contains(&reason) {
                reasons.push(reason);
            }
        }
        for reason in reasons {
            let ids: Vec<&str> = report
                .not_checked
                .iter()
                .filter(|(_, other)| other == reason)
                .map(|(id, _)| *id)
                .collect();
            text.push_str(&format!("  {reason}\n    {}\n", ids.join("\n    ")));
        }
    }
    let counted = |count: usize, noun: &str| match count {
        1 => format!("1 {noun}"),
        _ => format!("{count} {noun}s"),
    };
    let not_run = match report.not_checked.len() {
        0 => String::new(),
        count => format!(", {} not run", counted(count, "check")),
    };
    text.push_str(&format!(
        "{}, {}{not_run}.\n",
        counted(errors, "error"),
        counted(warnings, "warning")
    ));
    let data = json!({
        "findings": report.findings.iter().map(Finding::to_json).collect::<Vec<_>>(),
        "errorCount": errors,
        "warningCount": warnings,
        "notCheckedLocally": report
            .not_checked
            .iter()
            .map(|(id, reason)| json!({ "id": id, "reason": reason }))
            .collect::<Vec<_>>(),
    });
    Ok(Outcome::new(data, text).failed(errors > 0))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finding_ids_are_unique_and_well_formed() {
        let mut ids: Vec<&str> = FINDINGS.iter().map(|(id, _, _)| *id).collect();
        for id in &ids {
            let (area, problem) = id.split_once('/').expect(id);
            assert!(["env", "rn", "config", "native", "modules", "generate"].contains(&area));
            assert!(
                problem.chars().all(|c| c.is_ascii_lowercase() || c == '-'),
                "{id}"
            );
        }
        ids.sort_unstable();
        ids.dedup();
        assert_eq!(ids.len(), FINDINGS.len());
    }

    #[test]
    fn reads_values_out_of_react_native_sources() {
        let ruby = "def self.min_xcode_version_supported\n  return '16.1'\nend";
        assert_eq!(
            after(ruby, "def self.min_xcode_version_supported", "'", "'"),
            Some("16.1")
        );
        assert_eq!(
            after("kotlinExtension.jvmToolchain(17)", "jvmToolchain", "(", ")"),
            Some("17")
        );
        assert_eq!(after("nothing", "jvmToolchain", "(", ")"), None);
    }
}
