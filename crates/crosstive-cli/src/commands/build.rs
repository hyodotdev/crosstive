//! `crosstive build`: makes the native project match the app, resolves its
//! native libraries, then compiles the app with the platform's own tool.

use std::fs;
use std::io;
use std::path::Path;
use std::process::{Command, Stdio};

use serde_json::json;

use crate::cli::{Invocation, PLATFORMS};
use crate::config::{self, Config, PackageManager, WebOutput};
use crate::native_project::{self, Change};
use crate::output::{Failure, Outcome};
use crate::project;

/// Files whose change means the installed pods may not match the app.
const POD_INPUTS: &[&str] = &[
    "package.json",
    "package-lock.json",
    "bun.lock",
    "yarn.lock",
    "pnpm-lock.yaml",
];

/// Whether `pod install` has to run in `directory`: it never ran, the Podfile
/// changed since, or a dependency did.
fn pods_are_stale(root: &Path, directory: &str) -> bool {
    let read = |path: &str| fs::read(root.join(directory).join(path)).ok();
    let Some(installed) = read("Pods/Manifest.lock") else {
        return true;
    };
    if read("Podfile.lock") != Some(installed) {
        return true;
    }
    let changed = |path: &Path| fs::metadata(path).and_then(|file| file.modified()).ok();
    let installed = changed(&root.join(directory).join("Pods/Manifest.lock"));
    POD_INPUTS
        .iter()
        .any(|input| changed(&root.join(input)) > installed)
}

/// Starts an argument that runs a small script of ours before Node.js runs the tool.
pub const NODE_PRELOAD: &str = "--import=data:text/javascript,";

/// Runs one tool in `directory` and waits for it. Its output goes to the
/// terminal; with `--json`, to stderr, so stdout stays one JSON object.
pub fn step(
    json: bool,
    directory: &Path,
    program: &str,
    arguments: &[&str],
) -> Result<(), Failure> {
    let shown: Vec<&str> = arguments
        .iter()
        .copied()
        .filter(|argument| !argument.starts_with(NODE_PRELOAD))
        .collect();
    let shown = format!("{program} {}", shown.join(" "));
    let mut command = Command::new(program);
    command.args(arguments).current_dir(directory);
    if json {
        command.stdout(Stdio::from(io::stderr()));
    }
    // CocoaPods stops on a terminal that names no UTF-8 locale.
    if std::env::var_os("LANG").is_none() {
        command.env("LANG", "en_US.UTF-8");
    }
    // The build asks `crosstive` whether the project is up to date: this one wrote it.
    if let Ok(binary) = std::env::current_exe() {
        command.env("CROSSTIVE_BINARY", binary);
    }
    match command.status() {
        Ok(status) if status.success() => Ok(()),
        Ok(_) => Err(Failure::new(
            "COMMAND_FAILED",
            format!("`{shown}` failed. Its output is above."),
        )),
        Err(error) => Err(Failure::new(
            "COMMAND_FAILED",
            format!("`{program}` could not start: {error}."),
        )),
    }
}

/// The platform a command names, when the app can build it.
pub fn platform<'a>(
    root: &Path,
    command: &str,
    platforms: &[&str],
    positionals: &'a [String],
) -> Result<(&'a str, &'a [String]), Failure> {
    let listed: Vec<String> = platforms.iter().map(|name| format!("`{name}`")).collect();
    let (platform, arguments) = match positionals {
        [platform, arguments @ ..] if platforms.contains(&platform.as_str()) => {
            (platform.as_str(), arguments)
        }
        _ => {
            return Err(Failure::usage(format!(
                "`{command}` needs a platform: {}.",
                listed.join(", ")
            )));
        }
    };
    // Without this file it is another directory, and missing packages are not the problem.
    if !root.join(config::FILE).is_file() {
        Config::load(root)?;
    }
    if platform == "tvos" && !project::uses_react_native_tvos(root) {
        return Err(Failure::new(
            "CONFIG_INVALID",
            "tvOS needs react-native-tvos. Set `react-native` in package.json to `npm:react-native-tvos@<version>`, the release that matches React Native's.",
        ));
    }
    Ok((platform, arguments))
}

/// React Native's CLI in the app.
pub fn react_native_cli(root: &Path) -> Result<String, Failure> {
    match project::resolve(root, "react-native") {
        Some(package) => Ok(package.join("cli.js").to_string_lossy().into_owned()),
        None => Err(Failure::new(
            "DEPENDENCIES_NOT_INSTALLED",
            "`react-native` is not in node_modules. Install dependencies first.",
        )),
    }
}

/// Whether React Native's `--mode` names a release build, such as `Release`
/// on iOS and `freeRelease` on Android.
pub fn is_release(arguments: &[impl AsRef<str>]) -> bool {
    let mode = arguments
        .iter()
        .map(AsRef::as_ref)
        .enumerate()
        .find_map(|(at, argument)| {
            if argument == "--mode" {
                return arguments.get(at + 1).map(AsRef::as_ref);
            }
            argument.strip_prefix("--mode=")
        });
    mode.is_some_and(|mode| mode.to_ascii_lowercase().ends_with("release"))
}

/// Runs React Native's CLI, the first of `arguments`, for `platform`. With `xcpretty` it does not
/// show that Xcode could not sign the app, so the failure of such a build names the setting.
pub fn react_native_step(
    json: bool,
    root: &Path,
    platform: &str,
    arguments: &[&str],
) -> Result<(), Failure> {
    step(json, root, "node", arguments).map_err(|mut failure| {
        let has_team = Config::load(root).is_ok_and(|config| config.ios.team_id.is_some());
        let for_device = is_release(arguments) || arguments.contains(&"--device");
        if platform == "ios" && for_device && !has_team {
            failure.message += " An app for a device is signed, which needs your Apple team in `ios.teamId` of crosstive.json. One for the simulator does not.";
        }
        failure
    })
}

/// Makes the native directory of `platform` match the app and resolves its
/// native libraries, so the platform's build tool can compile it.
pub fn prepare(root: &Path, platform: &str, json: bool) -> Result<Vec<Change>, Failure> {
    let changes = native_project::update(root, platform)?;
    if matches!(platform, "ios" | "tvos") {
        let config = Config::load(root)?;
        match native_project::package_manager(root, &config)? {
            // Downloads React Native's frameworks once and links the installed libraries.
            PackageManager::Swiftpm => {
                step(json, root, "node", &[&react_native_cli(root)?, "spm"]).map_err(
                    |mut failure| {
                        failure.message += " When it names a library without a Package.swift, the app can also build with CocoaPods: https://crosstive.hyo.dev/guides/libraries#a-library-without-package-swift";
                        failure
                    },
                )?;
            }
            PackageManager::Cocoapods if !changes.is_empty() || pods_are_stale(root, platform) => {
                step(json, &root.join(platform), "pod", &["install"])?;
            }
            PackageManager::Cocoapods => {}
        }
    }
    Ok(changes)
}

/// What a web host serves, inside `web/`.
const WEB_DIST: &str = "web/dist";

/// Bundles the app for the browser into `web/dist/`, beside the page that
/// loads it. `arguments` go to the bundler. When `web.output` asks for rendered
/// pages, bundles the app for a server too and lets the router render them.
fn compile_web<'a>(
    root: &Path,
    cli: &str,
    arguments: impl Iterator<Item = &'a str>,
    json: bool,
) -> Result<(), Failure> {
    let output = Config::load(root)?.web.output.unwrap_or_default();
    let rendered = match (output, project::resolve(root, "@crosstive/router")) {
        (WebOutput::Single, _) => None,
        (WebOutput::Static, Some(router)) => Some(("static", router)),
        (WebOutput::Server, Some(router)) => Some(("server", router)),
        (_, None) => {
            return Err(Failure::new(
                "CONFIG_INVALID",
                "`web.output` renders the pages of `@crosstive/router`, which is not installed. Install it, or remove the key.",
            ));
        }
    };
    let dist = root.join(WEB_DIST);
    let io = |error: io::Error| Failure::io(&dist, &error);
    // A page of a route that is gone must not stay, nor an earlier server.
    if dist.exists() {
        fs::remove_dir_all(&dist).map_err(io)?;
    }
    let _ = fs::remove_file(root.join("web/server.mjs"));
    fs::create_dir_all(&dist).map_err(io)?;
    let bundle = |entry: &str, file: &str, rest: &[&str]| {
        let mut tool = vec![cli, "bundle", "--platform", "web", "--dev", "false"];
        tool.extend(["--config", "web/metro.config.js"]);
        tool.extend(["--entry-file", entry, "--bundle-output", file]);
        tool.extend(rest);
        step(json, root, "node", &tool)
    };
    let mut rest = vec!["--assets-dest", WEB_DIST];
    rest.extend(arguments);
    bundle("web/index.js", "web/dist/index.bundle.js", &rest)?;
    if let Ok(fonts) = fs::read_dir(root.join("web/fonts")) {
        fs::create_dir_all(dist.join("fonts")).map_err(io)?;
        for font in fonts {
            let font = font.map_err(io)?;
            fs::copy(font.path(), dist.join("fonts").join(font.file_name())).map_err(io)?;
        }
    }
    if root.join("web/icon.png").exists() {
        fs::copy(root.join("web/icon.png"), dist.join("icon.png")).map_err(io)?;
    }
    let Some((output, router)) = rendered else {
        fs::copy(root.join("web/index.html"), dist.join("index.html")).map_err(io)?;
        return Ok(());
    };
    // Never downloaded, so it keeps the names an error's trace shows.
    let readable = ["--minify", "false"];
    bundle("web/server.js", "web/server.bundle.js", &readable)?;
    let script = router.join("bin/render-web.mjs");
    step(
        json,
        root,
        "node",
        &[&script.to_string_lossy(), "web", output],
    )
}

/// Compiles the prepared project with the platform's tool; `arguments` go to it.
fn compile(root: &Path, platform: &str, arguments: &[String], json: bool) -> Result<(), Failure> {
    let arguments = arguments.iter().map(String::as_str);
    if platform == "tvos" {
        // React Native's CLI builds `ios/`; Xcode's tool builds the Apple TV project.
        let name = Config::load(root)?.name;
        let workspace = format!("tvos/{name}.xcworkspace");
        let mut tool = vec!["-workspace", &workspace, "-scheme", &name];
        let before = tool.len();
        tool.extend(arguments);
        if tool.len() == before {
            tool.extend(["-sdk", "appletvsimulator"]);
        }
        return step(json, root, "xcodebuild", &tool);
    }
    let cli = react_native_cli(root)?;
    if platform == "web" {
        return compile_web(root, &cli, arguments, json);
    }
    let build = format!("build-{platform}");
    let mut tool = vec![cli.as_str(), &build];
    tool.extend(arguments);
    react_native_step(json, root, platform, &tool)
}

pub fn run(invocation: &Invocation) -> Result<Outcome, Failure> {
    let root = invocation.root();
    let json = invocation.switch("json");
    let check = invocation.switch("check");
    let clean = invocation.switch("clean");
    let (platform, arguments) = platform(&root, "build", PLATFORMS, invocation.positionals())?;
    if check && clean {
        return Err(Failure::usage(
            "`--check` writes nothing; it cannot run with `--clean`.",
        ));
    }
    if clean && !invocation.switch("yes") {
        return Err(Failure::confirmation(format!(
            "`--clean` deletes {platform}/ and everything in it. Pass `--yes` to confirm."
        )));
    }
    let config = Config::load(&root)?;
    let modules = project::installed_modules(&root)?;
    // Rendered before anything is deleted, so a bad input changes no file.
    let files = native_project::render(&root, &config, &modules, platform)?;

    let changes = if check {
        native_project::plan(&root, platform, &files)?
    } else {
        let directory = root.join(platform);
        if clean && directory.exists() {
            fs::remove_dir_all(&directory).map_err(|error| Failure::io(&directory, &error))?;
        }
        let changes = prepare(&root, platform, json)?;
        if !invocation.switch("no-compile") {
            compile(&root, platform, arguments, json)?;
        }
        changes
    };

    let mut text = String::new();
    for change in &changes {
        let verb = match (check, change.kind) {
            (false, kind) => kind,
            (true, "created") => "missing",
            (true, "updated") => "out of date",
            (true, _) => "stale",
        };
        text.push_str(&format!("{}: {verb}\n", change.path));
    }
    text.push_str(&match (check, changes.is_empty()) {
        (_, true) => format!("{platform}/: up to date.\n"),
        (false, false) => format!("{platform}/: {} files changed.\n", changes.len()),
        (true, false) => format!(
            "{platform}/: {} files differ. Run `npx crosstive build {platform}`.\n",
            changes.len()
        ),
    });
    let data = json!({
        "platform": platform,
        "modules": modules.iter().map(|module| module.package.as_str()).collect::<Vec<_>>(),
        "changes": changes
            .iter()
            .map(|change| json!({ "path": change.path, "change": change.kind }))
            .collect::<Vec<_>>(),
    });
    Ok(Outcome::new(data, text).failed(check && !changes.is_empty()))
}
