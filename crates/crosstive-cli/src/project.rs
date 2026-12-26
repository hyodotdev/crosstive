//! Reads what is installed in an app: its `package.json` and the Crosstive
//! modules among its dependencies.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use crosstive_codegen::{Declaration, manifest};
use crosstive_ir::{IR_VERSION, Module};
use serde_json::Value;

use crate::config;
use crate::output::Failure;

/// npm name of the runtime every module needs.
pub const RUNTIME_PACKAGE: &str = "crosstive";

/// A Crosstive module among the app's dependencies: a package that ships the
/// IR snapshot, which every generated module has.
#[derive(Debug)]
pub struct InstalledModule {
    /// npm name, such as `@crosstive/device`.
    pub package: String,
    pub version: String,
    pub directory: PathBuf,
    /// Its status and what it needs from the native projects.
    pub declaration: Declaration,
    /// The `crosstive` range in the module's `peerDependencies`.
    pub runtime_range: Option<String>,
    pub ir: Module,
}

/// One native requirement of a module and the members that declare it.
#[derive(Debug, PartialEq, Eq)]
pub struct Requirement {
    pub platform: String,
    pub value: String,
    /// JavaScript names of the members.
    pub members: Vec<String>,
}

impl InstalledModule {
    /// The module's requirements, one entry per platform and value.
    pub fn requirements(&self) -> Vec<Requirement> {
        let mut found: BTreeMap<(String, String), Vec<String>> = BTreeMap::new();
        for member in &self.ir.members {
            for requirement in &member.requires {
                found
                    .entry((requirement.platform.clone(), requirement.value.clone()))
                    .or_default()
                    .push(crosstive_codegen::names::camel(&member.name));
            }
        }
        found
            .into_iter()
            .map(|((platform, value), members)| Requirement {
                platform,
                value,
                members,
            })
            .collect()
    }

    /// Values this module requires on `platform`.
    pub fn required_on(&self, platform: &str) -> Vec<String> {
        self.requirements()
            .into_iter()
            .filter(|requirement| requirement.platform == platform)
            .map(|requirement| requirement.value)
            .collect()
    }
}

pub fn read_json(path: &Path) -> Option<Value> {
    serde_json::from_str(&fs::read_to_string(path).ok()?).ok()
}

/// Names in `dependencies` and `devDependencies` of the `package.json` in
/// `root`, sorted. React Native links the same set.
pub fn dependencies(root: &Path) -> Result<Vec<String>, Failure> {
    let path = root.join("package.json");
    let package = read_json(&path).filter(Value::is_object).ok_or_else(|| {
        Failure::new(
            "IO_ERROR",
            format!("{} is missing or is not a JSON object.", path.display()),
        )
    })?;
    let mut names: Vec<String> = ["dependencies", "devDependencies"]
        .iter()
        .filter_map(|key| package[key].as_object())
        .flat_map(|table| table.keys().cloned())
        .collect();
    names.sort();
    names.dedup();
    Ok(names)
}

/// Whether the app's `react-native` is react-native-tvos, which builds for
/// Apple TV as well as iOS and Android.
pub fn uses_react_native_tvos(root: &Path) -> bool {
    read_json(&root.join("package.json")).is_some_and(|package| {
        ["dependencies", "devDependencies"].iter().any(|key| {
            package[key]["react-native"]
                .as_str()
                .is_some_and(|spec| spec.starts_with("npm:react-native-tvos@"))
        })
    })
}

/// Where Node would load `package` from, starting at `root`.
pub fn resolve(root: &Path, package: &str) -> Option<PathBuf> {
    let above = directories_above(root, package)?;
    let start = root.canonicalize().ok()?;
    let directory = start.ancestors().nth(above)?;
    Some(directory.join("node_modules").join(package))
}

/// How many directories above `root` the `node_modules` with `package` is.
pub fn directories_above(root: &Path, package: &str) -> Option<usize> {
    let start = root.canonicalize().ok()?;
    start.ancestors().position(|directory| {
        directory
            .join("node_modules")
            .join(package)
            .join("package.json")
            .is_file()
    })
}

/// `text` with what `fill` gives for the name in each `<open>name<close>`, or
/// `None` when one is not closed or `fill` has nothing for it.
pub fn fill_placeholders(
    text: &str,
    (open, close): (&str, char),
    mut fill: impl FnMut(&str) -> Option<String>,
) -> Option<String> {
    let mut filled = String::new();
    let mut rest = text;
    while let Some(at) = rest.find(open) {
        let (name, after) = rest[at + open.len()..].split_once(close)?;
        filled.push_str(&rest[..at]);
        filled.push_str(&fill(name)?);
        rest = after;
    }
    filled.push_str(rest);
    Some(filled)
}

/// `scheme` with `a` for each Xcode build setting, `$(NAME)`, that it holds.
fn without_build_settings(scheme: &str) -> Option<String> {
    fill_placeholders(scheme, ("$(", ')'), |name| {
        config::is_identifier(name).then(|| "a".into())
    })
}

/// Whether `scheme` is a URL scheme once Xcode fills in its build settings.
/// Text an app supplies may have capitals.
pub fn is_scheme_with_build_settings(scheme: &str) -> bool {
    without_build_settings(scheme)
        .is_some_and(|scheme| config::is_url_scheme(&scheme.to_ascii_lowercase()))
}

/// Whether a module's URL scheme is one once its `${Key}` and `$(NAME)` are
/// filled in.
fn is_scheme_pattern(scheme: &str) -> bool {
    fill_placeholders(scheme, ("${", '}'), |key| {
        config::is_plist_key(key).then(|| "a".into())
    })
    .and_then(|scheme| without_build_settings(&scheme))
    .is_some_and(|scheme| config::is_url_scheme(&scheme))
}

/// The fonts that the app's dependencies bring, from `crosstive.fonts` in the
/// `package.json` of each.
pub fn package_fonts(root: &Path) -> Result<Vec<String>, Failure> {
    let mut fonts = Vec::new();
    // `create` draws the native projects before there is a package.json. Where
    // one should be, `installed_modules` reports that it is missing.
    for package in dependencies(root).unwrap_or_default() {
        let Some(directory) = resolve(root, &package) else {
            continue;
        };
        let listed = read_json(&directory.join("package.json"))
            .map(|manifest| manifest["crosstive"]["fonts"].clone())
            .unwrap_or_default();
        for font in listed.as_array().into_iter().flatten() {
            let path = font
                .as_str()
                .filter(|font| config::is_font_file(font))
                .map(|font| directory.join(font))
                .filter(|path| path.is_file())
                .ok_or_else(|| {
                    Failure::new(
                        "MODULE_INVALID",
                        format!(
                            "`crosstive.fonts` in the package.json of {package} lists {font}, which is not a `.ttf` or `.otf` file in the package."
                        ),
                    )
                })?;
            fonts.push(path.to_string_lossy().into_owned());
        }
    }
    Ok(fonts)
}

/// The Crosstive modules among the dependencies of the app in `root`.
pub fn installed_modules(root: &Path) -> Result<Vec<InstalledModule>, Failure> {
    let mut modules = Vec::new();
    for package in dependencies(root)? {
        let Some(directory) = resolve(root, &package) else {
            return Err(Failure::new(
                "DEPENDENCIES_NOT_INSTALLED",
                format!(
                    "`{package}` is in package.json but not in node_modules. Install dependencies first."
                ),
            ));
        };
        let Ok(snapshot) = fs::read_to_string(directory.join(manifest::IR_SNAPSHOT)) else {
            continue;
        };
        let invalid = |what: &str| {
            Failure::new(
                "MODULE_INVALID",
                format!("{}: {what}.", directory.display()),
            )
        };
        let ir = Module::from_json(&snapshot)
            .map_err(|_| invalid("spec.ir.json is not a module IR; reinstall the package"))?;
        if ir.ir_version != IR_VERSION {
            return Err(invalid(&format!(
                "spec.ir.json has IR version {}, and this CLI reads version {IR_VERSION}; install matching versions of `crosstive` and the module",
                ir.ir_version
            )));
        }
        let manifest = read_json(&directory.join("package.json"))
            .ok_or_else(|| invalid("package.json is not JSON"))?;
        let declaration = Declaration::read(&directory)
            .map_err(|_| invalid("crosstive-module.json has a field this CLI does not know; install matching versions of `crosstive` and the module"))?;
        // A build writes each URL into a Gradle script.
        let repositories = &declaration.android.maven_repositories;
        if !repositories
            .iter()
            .all(|url| url.starts_with("https://") && config::is_plain_text(url))
        {
            return Err(invalid(&format!(
                "`android.mavenRepositories` in crosstive-module.json must be `https://` URLs, and each {}",
                config::PLAIN_TEXT.trim_end_matches('.')
            )));
        }
        for (key, value) in &declaration.ios.info_plist {
            if !config::is_plist_key(key) {
                return Err(invalid(&format!(
                    "`ios.infoPlist` key `{key}` in crosstive-module.json must hold only letters, digits, `_`, `-`, and `.`"
                )));
            }
            if let Some(problem) = config::plist_problem(value) {
                return Err(invalid(&format!(
                    "`ios.infoPlist.{key}` in crosstive-module.json {}",
                    problem.trim_end_matches('.')
                )));
            }
        }
        if let Some(scheme) = declaration
            .ios
            .url_schemes
            .iter()
            .find(|scheme| !is_scheme_pattern(scheme))
        {
            return Err(invalid(&format!(
                "`ios.urlSchemes` in crosstive-module.json holds `{scheme}`; a scheme starts with a lowercase letter and holds lowercase letters, digits, `+`, `-`, `.`, `${{Key}}` for an Info.plist key, and `$(NAME)` for a build setting"
            )));
        }
        if let Some(extension) = &declaration.ios.extension {
            // The name becomes the name of a target and the end of a bundle ID.
            if !config::is_name(&extension.name) {
                return Err(invalid(
                    "`ios.extension.name` in crosstive-module.json must start with a letter and hold only letters and digits",
                ));
            }
            if !extension
                .sources
                .iter()
                .all(|path| config::is_relative_path(path) && path.ends_with(".swift"))
            {
                return Err(invalid(
                    "`ios.extension.sources` in crosstive-module.json must be paths of `.swift` files inside the module",
                ));
            }
        }
        // A build writes each name into a resource file and a Gradle script.
        let is_resource_name = |name: &String| {
            name.starts_with(|c: char| c.is_ascii_alphabetic() || c == '_')
                && name
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.'))
        };
        if !declaration.android.build_ids.iter().all(is_resource_name) {
            return Err(invalid(
                "`android.buildIds` in crosstive-module.json must be names of string resources",
            ));
        }
        modules.push(InstalledModule {
            version: manifest["version"].as_str().unwrap_or_default().to_owned(),
            declaration,
            runtime_range: manifest["peerDependencies"][RUNTIME_PACKAGE]
                .as_str()
                .map(str::to_owned),
            package,
            directory,
            ir,
        });
    }
    Ok(modules)
}
