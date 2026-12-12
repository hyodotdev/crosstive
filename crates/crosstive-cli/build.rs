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
    println!("cargo:rerun-if-changed={}", modules.display());
    let mut names: Vec<String> = fs::read_dir(&modules)
        .expect("the modules directory")
        .filter_map(|entry| {
            let directory = entry.expect("a directory entry").path();
            let manifest = fs::read_to_string(directory.join("crosstive-module.json")).ok()?;
            println!(
                "cargo:rerun-if-changed={}",
                directory.join("crosstive-module.json").display()
            );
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
