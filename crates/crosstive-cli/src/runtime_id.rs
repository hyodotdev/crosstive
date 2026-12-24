//! Names the native code of an app, so that an update of its JavaScript runs
//! only where that code is installed.

use std::collections::BTreeMap;
use std::path::Path;

use sha2::{Digest, Sha256};

use crate::commands::updates::hex;
use crate::config::Config;
use crate::native_project;
use crate::output::Failure;
use crate::project::{self, InstalledModule};

pub struct RuntimeId {
    pub id: String,
    /// What it is made of: each native file and each package with native code.
    pub parts: BTreeMap<String, String>,
}

/// The id of the app's native code on `platform`. It changes with the native
/// project and with the packages that bring native code. The app's version,
/// its pictures, and `updates` itself change nothing for JavaScript.
pub fn of(
    root: &Path,
    config: &Config,
    modules: &[InstalledModule],
    platform: &str,
) -> Result<RuntimeId, Failure> {
    let config = config.for_runtime_id();
    let mut parts = BTreeMap::new();
    for file in native_project::render(root, &config, modules, platform)? {
        let is_record = file.path.ends_with(native_project::RECORD);
        if !is_record && !file.path.ends_with(".png") {
            parts.insert(file.path, digest(&file.bytes));
        }
    }
    // tvOS builds the files of the iOS app.
    let own = Path::new("native").join(if platform == "tvos" { "ios" } else { platform });
    add_files(root, &own, &mut parts)?;
    for package in project::dependencies(root)? {
        let Some(directory) = project::resolve(root, &package) else {
            continue;
        };
        if !has_native_code(&directory) {
            continue;
        }
        let version = project::read_json(&directory.join("package.json"))
            .and_then(|manifest| manifest["version"].as_str().map(str::to_owned))
            .unwrap_or_default();
        parts.insert(package, version);
    }
    let mut hash = Sha256::new();
    for (name, value) in &parts {
        hash.update(format!("{name}\n{value}\n"));
    }
    Ok(RuntimeId {
        id: hex(&hash.finalize())[..16].to_owned(),
        parts,
    })
}

/// Adds each file in `directory` of the app, whose contents the project's own files do not name.
/// Line ends do not count, because Git changes them on Windows.
fn add_files(
    root: &Path,
    directory: &Path,
    parts: &mut BTreeMap<String, String>,
) -> Result<(), Failure> {
    let Ok(entries) = root.join(directory).read_dir() else {
        return Ok(());
    };
    for name in entries.flatten().map(|entry| entry.file_name()) {
        // Such as `.DS_Store`, which no build reads, and pictures, which change nothing for JavaScript.
        let text = name.to_string_lossy();
        if text.starts_with('.') || text.ends_with(".png") {
            continue;
        }
        let path = directory.join(name);
        if root.join(&path).is_dir() {
            add_files(root, &path, parts)?;
        } else {
            let bytes =
                std::fs::read(root.join(&path)).map_err(|error| Failure::io(&path, &error))?;
            let name = path.to_string_lossy().replace('\\', "/");
            parts.insert(name, digest(&without_returns(&bytes)));
        }
    }
    Ok(())
}

fn without_returns(bytes: &[u8]) -> Vec<u8> {
    let mut kept = Vec::with_capacity(bytes.len());
    for (index, byte) in bytes.iter().enumerate() {
        if *byte != b'\r' || bytes.get(index + 1) != Some(&b'\n') {
            kept.push(*byte);
        }
    }
    kept
}

fn digest(bytes: &[u8]) -> String {
    hex(&Sha256::digest(bytes))[..16].to_owned()
}

/// Whether React Native links native code from the package in `directory`.
fn has_native_code(directory: &Path) -> bool {
    directory.join("android").is_dir()
        || directory.join("Package.swift").is_file()
        || directory.read_dir().is_ok_and(|mut entries| {
            entries.any(|entry| {
                entry
                    .is_ok_and(|entry| entry.path().extension().is_some_and(|end| end == "podspec"))
            })
        })
}
