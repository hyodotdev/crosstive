//! `crosstive add`: official modules into the app's `package.json`, each at
//! its newest version for the app's `crosstive`.

use std::fs;
use std::io::ErrorKind;
use std::path::Path;

use serde_json::{Map, Value, json};

use crate::cli::Invocation;
use crate::commands::create::running_package_manager;
use crate::config;
use crate::output::{Failure, Outcome};
use crate::registry;
use crate::suggest;
use crate::template;

const RUNTIME_PACKAGE: &str = "crosstive";
/// A package that is not a module, but released and added as one is. An
/// app builds only the native code of its own dependencies, so `add` writes what
/// the package needs beside it.
struct Library {
    name: &'static str,
    modules: &'static [&'static str],
    /// Packages of others, added at the template's version when the app has none.
    others: &'static [&'static str],
}

const LIBRARIES: [Library; 2] = [
    Library {
        name: "router",
        modules: &[],
        others: &["react-native-safe-area-context", "react-native-screens"],
    },
    Library {
        name: "ui",
        modules: &["haptics"],
        others: &["react-native-safe-area-context"],
    },
];

/// One dependency `add` wrote: `from` is `None` when it was not there.
struct Change {
    package: String,
    from: Option<String>,
    to: String,
}

pub fn run(invocation: &Invocation) -> Result<Outcome, Failure> {
    let root = invocation.root();
    let version = template::runtime_version();

    let mut packages = Vec::new();
    let mut implied = Vec::new();
    let mut needed: Vec<&str> = Vec::new();
    for word in invocation.positionals() {
        let name = word.strip_prefix("@crosstive/").unwrap_or(word);
        let library = LIBRARIES.iter().find(|library| library.name == name);
        if library.is_none() && !template::MODULES.contains(&name) {
            let libraries = LIBRARIES.each_ref().map(|library| library.name);
            let meant = suggest::closest(
                name.trim_start_matches("expo-"),
                template::MODULES.iter().copied().chain(libraries),
            );
            let help = match meant {
                Some(meant) => format!("Did you mean `{meant}`?"),
                None => format!(
                    "The modules are: {}. Beside them there are: {}.",
                    template::MODULES.join(", "),
                    libraries.join(", ")
                ),
            };
            return Err(Failure::new(
                "MODULE_UNKNOWN",
                format!("`{word}` is not an official Crosstive module. {help}"),
            ));
        }
        let modules = library.map_or(&[][..], |library| library.modules);
        needed.extend(library.map_or(&[][..], |library| library.others));
        packages.push(format!("@crosstive/{name}"));
        implied.extend(modules.iter().map(|name| format!("@crosstive/{name}")));
    }
    let path = root.join("package.json");
    let text = fs::read_to_string(&path).map_err(|error| {
        if error.kind() != ErrorKind::NotFound {
            return Failure::io(&path, &error);
        }
        Failure::new(
            "IO_ERROR",
            format!("{} is missing; run `add` in the app.", path.display()),
        )
    })?;
    let manifest: Value = serde_json::from_str(&text).map_err(|error| {
        Failure::new(
            "IO_ERROR",
            format!("{} is not JSON: {error}.", path.display()),
        )
    })?;

    if !manifest.is_object() {
        return Err(Failure::new(
            "IO_ERROR",
            format!("{} is not a JSON object.", path.display()),
        ));
    }
    for table in ["dependencies", "devDependencies"] {
        if manifest.get(table).is_some_and(|value| !value.is_object()) {
            return Err(Failure::new(
                "IO_ERROR",
                format!("`{table}` in {} is not an object.", path.display()),
            ));
        }
    }

    // The app's other packages follow, since each is built for one `crosstive`.
    // A link or a file, as in a monorepo, is the app's own choice.
    let others = template::MODULES
        .iter()
        .chain(LIBRARIES.iter().map(|library| &library.name))
        .map(|name| format!("@crosstive/{name}"))
        .filter(|package| {
            declared(&manifest, package).is_some_and(|range| {
                range.starts_with(|c: char| c.is_ascii_digit() || "^~".contains(c))
            })
        });
    packages.extend(others);
    packages.extend(
        implied
            .into_iter()
            .filter(|package| declared(&manifest, package).is_none()),
    );
    packages.sort();
    packages.dedup();

    // Modules are pinned to a version built for the runtime; an app's own range
    // for `crosstive` is left alone, and `doctor` reports a mismatch.
    let versions = registry::versions(&version, &packages);
    let mut wanted: Vec<(String, String)> = packages
        .into_iter()
        .map(|package| {
            let to = versions.of(&package, declared(&manifest, &package).as_deref());
            (package, to)
        })
        .collect();
    if declared(&manifest, RUNTIME_PACKAGE).is_none() {
        wanted.insert(0, (RUNTIME_PACKAGE.to_owned(), version.clone()));
    }
    needed.sort_unstable();
    needed.dedup();
    let template: Value =
        serde_json::from_str(template::source("app/package.json")).expect("the template's is JSON");
    for package in needed {
        if declared(&manifest, package).is_none() {
            let range = declared(&template, package).expect("a new app has every library's needs");
            wanted.push((package.to_owned(), range));
        }
    }

    // Edited with `\n`, then written back with the file's own line ends.
    let crlf = text.contains("\r\n");
    let mut text = text.replace("\r\n", "\n");
    let mut changes = Vec::new();
    for (package, to) in wanted {
        let from = declared(&manifest, &package);
        if from.as_deref() == Some(to.as_str()) {
            continue;
        }
        // A package in `devDependencies` only stays there.
        let table = if from.is_some() && manifest["dependencies"].get(&package).is_none() {
            "devDependencies"
        } else {
            "dependencies"
        };
        text = set_dependency(&text, table, &package, &to);
        changes.push(Change { package, from, to });
    }
    if !changes.is_empty() {
        if crlf {
            text = text.replace('\n', "\r\n");
        }
        fs::write(&path, &text).map_err(|error| Failure::io(&path, &error))?;
    }

    let next = if changes.is_empty() {
        Vec::new()
    } else {
        next_steps(&root, cfg!(target_os = "macos"))
    };
    let missing = missing_keys(&root, &changes);
    let mut out = String::new();
    for change in &changes {
        match &change.from {
            Some(from) => out.push_str(&format!(
                "Changed {} from {from} to {}\n",
                change.package, change.to
            )),
            None => out.push_str(&format!("Added {} {}\n", change.package, change.to)),
        }
    }
    if changes.is_empty() {
        out.push_str(&format!(
            "package.json already has these modules for crosstive {version}.\n"
        ));
    } else {
        if !missing.is_empty() {
            out.push_str("\nSet in crosstive.json before you build:\n");
            for (key, module) in &missing {
                out.push_str(&format!(
                    "  {key}  https://crosstive.hyo.dev/modules/{module}\n"
                ));
            }
        }
        out.push_str("\nNext:\n");
        for step in &next {
            out.push_str(&format!("  {step}\n"));
        }
    }
    if !versions.complete {
        out.push_str(&format!(
            "\nThe npm registry did not answer, so a newer fix of a module may be missing. These are the versions for crosstive {version} that are known here; run `add` again later.\n"
        ));
    }
    Ok(Outcome::new(
        json!({
            "version": version,
            "newest": versions.complete,
            "changes": changes
                .iter()
                .map(|change| json!({
                    "package": change.package,
                    "from": change.from,
                    "to": change.to,
                }))
                .collect::<Vec<_>>(),
            "configure": missing.iter().map(|(key, _)| key).collect::<Vec<_>>(),
            "next": next,
        }),
        out,
    ))
}

/// The version range `package.json` gives `package`, in either table.
fn declared(manifest: &Value, package: &str) -> Option<String> {
    ["dependencies", "devDependencies"]
        .iter()
        .find_map(|table| manifest[table][package].as_str())
        .map(str::to_owned)
}

/// The keys the modules in `changes` need and `crosstive.json` does not set,
/// each with its module. An app without the file keeps its native projects by
/// hand, and `doctor` says what they need.
fn missing_keys(root: &Path, changes: &[Change]) -> Vec<(String, &'static str)> {
    if !root.join(config::FILE).is_file() {
        return Vec::new();
    }
    // A file with a mistake is the next build's to report.
    let Ok(config) = config::Config::load(root) else {
        return Vec::new();
    };
    let mut missing: Vec<(String, &'static str)> = Vec::new();
    for (module, keys) in template::REQUIRED {
        let package = format!("@crosstive/{module}");
        if !changes.iter().any(|change| change.package == package) {
            continue;
        }
        for (table, key) in *keys {
            let is_set = match *table {
                "ios.infoPlist" => config.ios.info_plist.contains_key(*key),
                _ => config.android.values.contains_key(*key),
            };
            let path = format!("{table}.{key}");
            if !is_set && !missing.iter().any(|(known, _)| *known == path) {
                missing.push((path, module));
            }
        }
    }
    missing
}

/// The commands that build the new modules into the app. An app without a
/// `crosstive.json` keeps its native projects by hand, so `doctor` says what
/// they need. Xcode and CocoaPods run only on macOS. The web bundle is named
/// only for an app that has one, which `doctor` would report as out of date.
fn next_steps(root: &Path, macos: bool) -> Vec<String> {
    let mut steps = vec![format!("{} install", package_manager(root))];
    if root.join(config::FILE).is_file() {
        if macos {
            steps.push("npx crosstive run ios".to_owned());
        }
        steps.push("npx crosstive run android".to_owned());
        if root.join("web").is_dir() {
            steps.push("npx crosstive build web".to_owned());
        }
        return steps;
    }
    steps.push("npx crosstive doctor".to_owned());
    for directory in ["ios", "tvos"] {
        if macos && root.join(directory).is_dir() {
            steps.push(format!("pod install --project-directory={directory}"));
        }
    }
    steps
}

/// The package manager whose lockfile is nearest, in the app or, for an app
/// in a workspace, above it; before the first install the one that runs this process.
fn package_manager(root: &Path) -> &'static str {
    const LOCKFILES: [(&str, &str); 5] = [
        ("bun.lock", "bun"),
        ("bun.lockb", "bun"),
        ("pnpm-lock.yaml", "pnpm"),
        ("yarn.lock", "yarn"),
        ("package-lock.json", "npm"),
    ];
    let start = root.canonicalize().unwrap_or_default();
    start
        .ancestors()
        .find_map(|directory| {
            LOCKFILES
                .iter()
                .find(|(lockfile, _)| directory.join(lockfile).is_file())
        })
        .map(|(_, manager)| *manager)
        .or_else(running_package_manager)
        .unwrap_or("npm")
}

/// `text` with `package` set to `version` in its top-level `table`, sorted as
/// npm writes it. Only that table's text changes, so the rest of the file
/// keeps its order and formatting. `text` must be a JSON object.
fn set_dependency(text: &str, table: &str, package: &str, version: &str) -> String {
    let unit = indent_unit(text);
    match find_table(text, table) {
        Some((start, end)) => {
            let mut entries: Map<String, Value> =
                serde_json::from_str(&text[start..end]).unwrap_or_default();
            entries.insert(package.to_owned(), json!(version));
            let line = &text[..start];
            let line = &line[line.rfind('\n').map_or(0, |at| at + 1)..];
            let indent: String = line.chars().take_while(|c| c.is_whitespace()).collect();
            format!(
                "{}{}{}",
                &text[..start],
                render(&entries, &indent, &unit),
                &text[end..]
            )
        }
        None => {
            let close = text.rfind('}').expect("a JSON object");
            let body = text[..close].trim_end();
            let comma = if body.ends_with('{') { "" } else { "," };
            let mut entries = Map::new();
            entries.insert(package.to_owned(), json!(version));
            format!(
                "{body}{comma}\n{unit}\"{table}\": {}\n{}",
                render(&entries, &unit, &unit),
                &text[close..]
            )
        }
    }
}

/// `{ ... }` with one entry a line, its keys sorted, under a key at `indent`.
fn render(entries: &Map<String, Value>, indent: &str, unit: &str) -> String {
    if entries.is_empty() {
        return "{}".to_owned();
    }
    let lines: Vec<String> = entries
        .iter()
        .map(|(key, value)| format!("{indent}{unit}{}: {value}", json!(key)))
        .collect();
    format!("{{\n{}\n{indent}}}", lines.join(",\n"))
}

/// The indentation of the file's first indented line; two spaces without one.
fn indent_unit(text: &str) -> String {
    text.lines()
        .map(|line| {
            line.chars()
                .take_while(|c| c.is_whitespace())
                .collect::<String>()
        })
        .find(|indent| !indent.is_empty())
        .unwrap_or_else(|| "  ".to_owned())
}

/// The byte range of the object value of the top-level key `table`, braces
/// included.
fn find_table(text: &str, table: &str) -> Option<(usize, usize)> {
    let bytes = text.as_bytes();
    let key = format!("\"{table}\"");
    let mut depth = 0;
    let mut index = 0;
    while index < bytes.len() {
        match bytes[index] {
            b'"' => {
                let end = string_end(bytes, index);
                if depth == 1 && text[index..end] == key {
                    let rest = text[end..].trim_start().strip_prefix(':')?.trim_start();
                    if !rest.starts_with('{') {
                        return None;
                    }
                    let start = text.len() - rest.len();
                    return Some((start, object_end(bytes, start)));
                }
                index = end;
                continue;
            }
            b'{' | b'[' => depth += 1,
            b'}' | b']' => depth -= 1,
            _ => {}
        }
        index += 1;
    }
    None
}

/// The index after the string that opens at `start`.
fn string_end(bytes: &[u8], start: usize) -> usize {
    let mut index = start + 1;
    while index < bytes.len() {
        match bytes[index] {
            b'\\' => index += 2,
            b'"' => return index + 1,
            _ => index += 1,
        }
    }
    bytes.len()
}

/// The index after the object that opens at `start`.
fn object_end(bytes: &[u8], start: usize) -> usize {
    let mut depth = 0;
    let mut index = start;
    while index < bytes.len() {
        match bytes[index] {
            b'"' => {
                index = string_end(bytes, index);
                continue;
            }
            b'{' => depth += 1,
            b'}' => {
                depth -= 1;
                if depth == 0 {
                    return index + 1;
                }
            }
            _ => {}
        }
        index += 1;
    }
    bytes.len()
}

#[cfg(test)]
mod tests {
    use super::*;

    const APP: &str = "{\n  \"name\": \"my-app\",\n  \"dependencies\": {\n    \"react\": \"19.2.0\",\n    \"@crosstive/kv\": \"0.1.0\"\n  },\n  \"scripts\": { \"ios\": \"react-native run-ios\" }\n}\n";

    #[test]
    fn adds_a_dependency_in_npm_order_and_leaves_the_rest() {
        let text = set_dependency(APP, "dependencies", "@crosstive/device", "0.2.0");
        assert_eq!(
            text,
            "{\n  \"name\": \"my-app\",\n  \"dependencies\": {\n    \"@crosstive/device\": \"0.2.0\",\n    \"@crosstive/kv\": \"0.1.0\",\n    \"react\": \"19.2.0\"\n  },\n  \"scripts\": { \"ios\": \"react-native run-ios\" }\n}\n"
        );
    }

    #[test]
    fn changes_the_version_already_there() {
        let text = set_dependency(APP, "dependencies", "@crosstive/kv", "0.2.0");
        assert!(text.contains("\"@crosstive/kv\": \"0.2.0\""));
        assert!(!text.contains("0.1.0"));
    }

    #[test]
    fn adds_the_table_when_the_app_has_none() {
        let text = set_dependency(
            "{\n    \"name\": \"x\"\n}\n",
            "dependencies",
            "crosstive",
            "0.2.0",
        );
        assert_eq!(
            text,
            "{\n    \"name\": \"x\",\n    \"dependencies\": {\n        \"crosstive\": \"0.2.0\"\n    }\n}\n"
        );
    }

    #[test]
    fn finds_only_the_top_level_key() {
        let text = "{\n  \"x\": { \"dependencies\": {} },\n  \"dependencies\": {}\n}\n";
        let (start, end) = find_table(text, "dependencies").unwrap();
        assert_eq!(start, text.rfind('{').unwrap());
        assert_eq!(&text[start..end], "{}");
    }
}
