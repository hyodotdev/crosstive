//! Finds module directories, reads their spec crates, and writes or checks
//! generated files on disk.

use std::collections::BTreeSet;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};

use crosstive_ir::{Module, ModuleKind};

use crate::native::DECLARATION_FILE;
use crate::parse::{SourceFile, SpecError, parse_spec};
use crate::{Declaration, Output, generate, manifest};

/// A directory that holds one module.
#[derive(Debug, Clone)]
pub struct ModuleDir {
    /// Absolute path.
    pub root: PathBuf,
    /// Path relative to the repository root, with `/` separators.
    pub display: String,
}

/// How one generated file on disk differs from what the generator produces.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Drift {
    Missing(String),
    Changed(String),
    /// A file in the generated directory that the generator no longer writes.
    Stale(String),
}

impl Drift {
    pub fn path(&self) -> &str {
        match self {
            Drift::Missing(path) | Drift::Changed(path) | Drift::Stale(path) => path,
        }
    }

    /// The state `generate --check` reports.
    pub fn label(&self) -> &'static str {
        match self {
            Drift::Missing(_) => "missing",
            Drift::Changed(_) => "out of date",
            Drift::Stale(_) => "stale",
        }
    }

    /// What `generate` did about it.
    pub fn fix(&self) -> &'static str {
        match self {
            Drift::Missing(_) => "created",
            Drift::Changed(_) => "updated",
            Drift::Stale(_) => "removed",
        }
    }
}

/// Result of generating or checking one module.
#[derive(Debug)]
pub struct ModuleReport {
    pub module: ModuleDir,
    pub errors: Vec<SpecError>,
    /// Files that differed before this run. In write mode they are now fixed.
    pub drift: Vec<Drift>,
}

/// Lists every module directory under the manifest's roots, sorted.
pub fn discover(repo_root: &Path) -> io::Result<Vec<ModuleDir>> {
    let mut modules = Vec::new();
    for pattern in manifest::MODULE_ROOTS {
        let parent = pattern
            .strip_suffix("/*")
            .expect("module roots end in `/*`");
        let Ok(entries) = fs::read_dir(repo_root.join(parent)) else {
            continue;
        };
        for entry in entries {
            let entry = entry?;
            let root = entry.path();
            if root.join(manifest::SPEC_DIR).join("Cargo.toml").is_file() {
                let name = entry.file_name().to_string_lossy().into_owned();
                modules.push(ModuleDir {
                    root,
                    display: format!("{parent}/{name}"),
                });
            }
        }
    }
    modules.sort_by(|a, b| a.display.cmp(&b.display));
    Ok(modules)
}

/// Reads every `.rs` file of a module's spec crate, sorted by path.
pub fn read_spec(module: &ModuleDir) -> io::Result<Vec<SourceFile>> {
    let mut files = Vec::new();
    let source = module.root.join(manifest::SPEC_DIR).join("src");
    collect_rust_files(&source, &mut files)?;
    files.sort();
    files
        .into_iter()
        .map(|path| {
            let relative = path.strip_prefix(&module.root).expect("under the module");
            Ok(SourceFile {
                path: format!("{}/{}", module.display, slashed(relative)),
                text: fs::read_to_string(&path)?,
            })
        })
        .collect()
}

fn collect_rust_files(dir: &Path, out: &mut Vec<PathBuf>) -> io::Result<()> {
    for entry in fs::read_dir(dir)? {
        let path = entry?.path();
        if path.is_dir() {
            collect_rust_files(&path, out)?;
        } else if path.extension().is_some_and(|e| e == "rs") {
            out.push(path);
        }
    }
    Ok(())
}

/// Checks that a spec crate depends on `crosstive` and nothing else.
pub fn check_dependencies(module: &ModuleDir) -> io::Result<Vec<SpecError>> {
    let manifest_path = module.root.join(manifest::SPEC_DIR).join("Cargo.toml");
    let text = fs::read_to_string(&manifest_path)?;
    let file = format!("{}/{}/Cargo.toml", module.display, manifest::SPEC_DIR);
    let mut errors = Vec::new();
    let mut in_dependencies = false;
    for (index, line) in text.lines().enumerate() {
        let line = line.trim();
        let mut dependency = None;
        if let Some(section) = line.strip_prefix('[') {
            let section = section.trim_end_matches(']').trim();
            let table = section.rsplit_once("dependencies");
            in_dependencies = table.is_some_and(|(_, rest)| rest.is_empty());
            // `[dependencies.name]` declares one dependency in its header.
            dependency = table
                .and_then(|(_, rest)| rest.strip_prefix('.'))
                .map(str::to_owned);
        } else if in_dependencies && !line.is_empty() && !line.starts_with('#') {
            dependency = line
                .split(['=', '.', ' '])
                .next()
                .map(|name| name.trim_matches('"').to_owned());
        }
        if let Some(name) = dependency
            && name != "crosstive"
        {
            errors.push(SpecError {
                file: file.clone(),
                line: index + 1,
                column: 1,
                message: format!("A spec crate cannot depend on `{name}`"),
                help: Some(
                    "A spec holds declarations only and depends on `crosstive` alone.".into(),
                ),
            });
        }
    }
    Ok(errors)
}

/// Compares `outputs` with the files under `root`.
pub fn drift(root: &Path, outputs: &[Output]) -> io::Result<Vec<Drift>> {
    let mut found = Vec::new();
    let expected: BTreeSet<&str> = outputs.iter().map(|o| o.path.as_str()).collect();
    for output in outputs {
        match fs::read_to_string(root.join(&output.path)) {
            Ok(current) if current == output.content => {}
            Ok(_) => found.push(Drift::Changed(output.path.clone())),
            Err(error) if error.kind() == io::ErrorKind::NotFound => {
                found.push(Drift::Missing(output.path.clone()));
            }
            Err(error) => return Err(error),
        }
    }
    let mut on_disk = Vec::new();
    let generated = root.join(manifest::GENERATED_DIR);
    if generated.is_dir() {
        collect_files(&generated, &mut on_disk)?;
    }
    for owned in manifest::OWNED_FILES {
        let path = root.join(owned);
        if path.is_file() {
            on_disk.push(path);
        }
    }
    for entry in fs::read_dir(root)? {
        let path = entry?.path();
        let owned = path.extension() == Some(manifest::OWNED_ROOT_EXTENSION.as_ref());
        if owned && path.is_file() {
            on_disk.push(path);
        }
    }
    on_disk.sort();
    for path in on_disk {
        let relative = slashed(path.strip_prefix(root).expect("under the module"));
        if !expected.contains(relative.as_str()) {
            found.push(Drift::Stale(relative));
        }
    }
    Ok(found)
}

fn collect_files(dir: &Path, out: &mut Vec<PathBuf>) -> io::Result<()> {
    for entry in fs::read_dir(dir)? {
        let path = entry?.path();
        if path.is_dir() {
            collect_files(&path, out)?;
        } else {
            out.push(path);
        }
    }
    Ok(())
}

/// Makes the files under `root` match `outputs`.
pub fn apply(root: &Path, outputs: &[Output], drift: &[Drift]) -> io::Result<()> {
    for item in drift {
        let path = root.join(item.path());
        match item {
            Drift::Stale(_) => fs::remove_file(&path)?,
            Drift::Missing(relative) | Drift::Changed(relative) => {
                let output = outputs
                    .iter()
                    .find(|o| &o.path == relative)
                    .expect("drift names an output");
                if let Some(parent) = path.parent() {
                    fs::create_dir_all(parent)?;
                }
                fs::write(&path, &output.content)?;
            }
        }
    }
    Ok(())
}

/// Why the app cannot create `module` when it starts, if it asks for that.
fn launch_error(module: &Module, declaration: &Declaration) -> Option<SpecError> {
    if !declaration.starts_at_launch {
        return None;
    }
    let (message, help) = if module.kind != ModuleKind::Platform {
        // The app creates the Swift or Kotlin class; a Rust module has neither.
        (
            "`startsAtLaunch` needs a module implemented in Swift and Kotlin",
            "Remove it, or make the module `kind = \"platform\"`.",
        )
    } else if module.members.is_empty() {
        // A module that only has views has no class to create.
        (
            "`startsAtLaunch` needs a module with at least one member",
            "Remove it, or add a member to the module trait.",
        )
    } else {
        return None;
    };
    Some(SpecError {
        file: DECLARATION_FILE.to_owned(),
        line: 1,
        column: 1,
        message: message.into(),
        help: Some(help.into()),
    })
}

/// Generates every module under `repo_root`. With `check`, nothing is
/// written and the report lists what would change.
pub fn run(repo_root: &Path, check: bool) -> io::Result<Vec<ModuleReport>> {
    let mut reports = Vec::new();
    for module in discover(repo_root)? {
        let mut errors = check_dependencies(&module)?;
        let mut found = Vec::new();
        match parse_spec(&read_spec(&module)?) {
            Ok(parsed) if errors.is_empty() => {
                let declaration = Declaration::read(&module.root)?;
                if let Some(error) = launch_error(&parsed, &declaration) {
                    errors.push(error);
                } else {
                    let outputs = generate(&parsed, &declaration);
                    found = drift(&module.root, &outputs)?;
                    if !check {
                        apply(&module.root, &outputs, &found)?;
                    }
                }
            }
            Ok(_) => {}
            Err(spec_errors) => errors.extend(spec_errors),
        }
        reports.push(ModuleReport {
            module,
            errors,
            drift: found,
        });
    }
    Ok(reports)
}

fn slashed(path: &Path) -> String {
    path.components()
        .map(|c| c.as_os_str().to_string_lossy())
        .collect::<Vec<_>>()
        .join("/")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn module(text: &str) -> Module {
        let files = [SourceFile {
            path: "modules/demo/spec/src/lib.rs".into(),
            text: text.into(),
        }];
        parse_spec(&files).expect("the spec is valid")
    }

    fn launch_message(text: &str) -> Option<String> {
        let declaration = Declaration {
            starts_at_launch: true,
            ..Declaration::default()
        };
        launch_error(&module(text), &declaration).map(|error| error.message)
    }

    const MEMBER: &str = "pub trait Demo {\n/// Gets.\nfn get(&self) -> u8;\n}\n";

    #[test]
    fn starting_at_launch_needs_a_swift_and_kotlin_class() {
        let platform = format!("/// Demo.\n#[crosstive::module(kind = \"platform\")]\n{MEMBER}");
        assert_eq!(launch_message(&platform), None);

        let rust = format!("/// Demo.\n#[crosstive::module(kind = \"rust\")]\n{MEMBER}");
        assert_eq!(
            launch_message(&rust).as_deref(),
            Some("`startsAtLaunch` needs a module implemented in Swift and Kotlin")
        );

        // Its bridges have no `launch` for the app to call.
        let only_views = "/// Demo.\n#[crosstive::module(kind = \"platform\")]\npub trait Demo {}\n\
             /// Badge.\n#[crosstive::view(name = \"Badge\", props = BadgeProps)]\npub trait Badge {}\n\
             /// Badge props.\n#[crosstive::record]\npub struct BadgeProps { pub text: String }\n";
        assert_eq!(
            launch_message(only_views).as_deref(),
            Some("`startsAtLaunch` needs a module with at least one member")
        );
        assert_eq!(
            launch_error(&module(only_views), &Declaration::default()),
            None
        );
    }
}
