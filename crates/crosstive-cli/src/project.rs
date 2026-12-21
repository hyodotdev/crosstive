//! Reads what is installed in an app: its `package.json` and the Crosstive
//! modules among its dependencies.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use crosstive_codegen::{Declaration, manifest};
use crosstive_ir::{IR_VERSION, Module};
use serde_json::Value;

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
    let start = root.canonicalize().ok()?;
    start
        .ancestors()
        .map(|directory| directory.join("node_modules").join(package))
        .find(|candidate| candidate.join("package.json").is_file())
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
        let repositories = &declaration.android.maven_repositories;
        if repositories.iter().any(|url| !url.starts_with("https://")) {
            return Err(invalid(
                "`android.mavenRepositories` in crosstive-module.json must be `https://` URLs",
            ));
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
