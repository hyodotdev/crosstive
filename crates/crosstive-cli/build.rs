//! Embeds the app template and the official modules into the binary, so the
//! published CLI needs no file next to it.

use std::fmt::Write as _;
use std::path::{Path, PathBuf};
use std::{env, fs};

/// Template sets under `packages/template`. `app` is written once by
/// `create`; `native` is rendered by every build; `parts` are files and
/// fragments a build adds when `crosstive.json` asks for them.
const SETS: &[&str] = &["app", "native", "parts"];

fn main() {
    let crate_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").expect("set by cargo"));
    let repository = crate_dir.join("../..");

    let template = repository.join("packages/template");
    println!("cargo:rerun-if-changed={}", template.display());
    let mut table = String::from("&[\n");
    for set in SETS {
        let root = template.join(set);
        let mut files = Vec::new();
        collect(&root, &mut files);
        files.sort();
        for file in files {
            let relative: Vec<_> = file
                .strip_prefix(&root)
                .expect("under the set")
                .components()
                .map(|part| part.as_os_str().to_string_lossy())
                .collect();
            let source = file.canonicalize().expect("a template file");
            writeln!(
                table,
                "    ({:?}, include_bytes!({:?})),",
                format!("{set}/{}", relative.join("/")),
                source
            )
            .expect("writes to a string");
        }
    }
    table.push_str("]\n");
    let out = PathBuf::from(env::var("OUT_DIR").expect("set by cargo"));
    fs::write(out.join("template.rs"), table).expect("writes the template table");

    // The implemented official modules, which `add` installs.
    let modules = repository.join("modules");
    // A new module adds its crate here. Cargo would search all of `modules`, with its build output.
    println!(
        "cargo:rerun-if-changed={}",
        repository.join("Cargo.lock").display()
    );
    let mut names: Vec<String> = fs::read_dir(&modules)
        .expect("the modules directory")
        .filter_map(|entry| {
            let directory = entry.expect("a directory entry").path();
            let manifest = fs::read_to_string(directory.join("crosstive-module.json")).ok()?;
            for file in ["crosstive-module.json", "spec.ir.json"] {
                println!("cargo:rerun-if-changed={}", directory.join(file).display());
            }
            let manifest: serde_json::Value =
                serde_json::from_str(&manifest).expect("crosstive-module.json is JSON");
            (manifest["status"] == "implemented").then(|| {
                directory
                    .file_name()
                    .expect("a name")
                    .to_string_lossy()
                    .into_owned()
            })
        })
        .collect();
    names.sort();
    fs::write(out.join("modules.rs"), format!("&{names:?}\n")).expect("writes the module list");
    let required: Vec<_> = names
        .iter()
        .map(|name| required_keys(&modules.join(name)))
        .collect();
    let table: Vec<_> = names.iter().zip(&required).collect();
    let table = format!("&{table:?}\n")
        .replace(", [(", ", &[(")
        .replace(", [])", ", &[])");
    fs::write(out.join("required.rs"), table).expect("writes the required keys");
}

/// The keys of `crosstive.json` an app with this module sets: the table each
/// is in, and its name.
fn required_keys(module: &Path) -> Vec<(&'static str, String)> {
    let json = |file: &str| -> serde_json::Value {
        let text = fs::read_to_string(module.join(file)).expect("a module file");
        serde_json::from_str(&text).expect("JSON")
    };
    let texts = |value: &serde_json::Value| -> Vec<String> {
        let list = value.as_array().into_iter().flatten();
        list.map(|item| item.as_str().expect("text").to_owned())
            .collect()
    };
    let mut keys = Vec::new();
    let spec = json("spec.ir.json");
    let members = spec["members"].as_array().into_iter().flatten();
    for needed in members.filter_map(|m| m["requires"].as_array()).flatten() {
        if needed["platform"] == "ios" {
            let key = needed["value"].as_str().expect("text").to_owned();
            keys.push(("ios.infoPlist", key));
        }
    }
    let values = texts(&json("crosstive-module.json")["android"]["values"]);
    keys.extend(values.into_iter().map(|key| ("android.values", key)));
    let mut seen = std::collections::BTreeSet::new();
    keys.retain(|key| seen.insert(key.clone()));
    keys
}

fn collect(directory: &Path, files: &mut Vec<PathBuf>) {
    for entry in fs::read_dir(directory).expect("a template directory") {
        let path = entry.expect("a directory entry").path();
        if path.is_dir() {
            collect(&path, files);
        } else if path.file_name().is_some_and(|name| name != ".DS_Store") {
            files.push(path);
        }
    }
}
