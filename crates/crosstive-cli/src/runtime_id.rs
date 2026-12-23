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
            parts.insert(
                file.path,
                hex(&Sha256::digest(&file.bytes))[..16].to_owned(),
            );
        }
    }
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
