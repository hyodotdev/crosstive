//! Which version of a Crosstive package an app takes: the newest one built
//! for the app's `crosstive`. A package can be released alone, so that may be
//! above the version of `crosstive` itself.

use std::collections::BTreeMap;
use std::process::{Command, Stdio};

use crate::semver;

/// The versions an app takes, and whether the registry answered for them all.
pub struct Versions {
    runtime: String,
    found: BTreeMap<String, String>,
    pub complete: bool,
}

impl Versions {
    /// The version of `package`. Without the registry's answer it is the one
    /// released with `crosstive`, or the later patch the app has: `declared`.
    pub fn of(&self, package: &str, declared: Option<&str>) -> String {
        if let Some(version) = self.found.get(package) {
            return version.clone();
        }
        let later = declared.filter(|declared| is_later_patch(declared, &self.runtime));
        later.unwrap_or(&self.runtime).to_owned()
    }
}

/// Asks the registry npm is set to use, with Node.js, which every app has.
pub fn versions(runtime: &str, packages: &[String]) -> Versions {
    let mut versions = Versions {
        runtime: runtime.to_owned(),
        found: BTreeMap::new(),
        complete: true,
    };
    // Nothing is released alone for a pre-release.
    if packages.is_empty() || runtime.contains('-') {
        return versions;
    }
    let registry = std::env::var("npm_config_registry")
        .ok()
        .filter(|url| !url.is_empty())
        .unwrap_or_else(|| "https://registry.npmjs.org".to_owned());
    let answer = Command::new("node")
        .args(["-e", include_str!("newest.js"), &registry, runtime])
        .args(packages)
        .stderr(Stdio::null())
        .output();
    if let Ok(output) = answer {
        versions.found = serde_json::from_slice(&output.stdout).unwrap_or_default();
    }
    versions.complete = packages
        .iter()
        .all(|package| versions.found.contains_key(package));
    versions
}

/// Whether `version` is an exact version of the same `major.minor`, above.
fn is_later_patch(version: &str, runtime: &str) -> bool {
    let exact = version.chars().all(|c| c.is_ascii_digit() || c == '.');
    match (semver::parse(version), semver::parse(runtime)) {
        (Some(a), Some(b)) => exact && (a.0, a.1) == (b.0, b.1) && a.2 > b.2,
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn without_an_answer_an_app_keeps_a_later_patch_only() {
        let versions = Versions {
            runtime: "0.2.5".to_owned(),
            found: BTreeMap::from([("@crosstive/kv".to_owned(), "0.2.7".to_owned())]),
            complete: false,
        };
        assert_eq!(versions.of("@crosstive/kv", Some("0.2.9")), "0.2.7");
        for (declared, taken) in [
            (None, "0.2.5"),
            (Some("0.2.6"), "0.2.6"),
            (Some("0.2.4"), "0.2.5"),
            (Some("^0.2.6"), "0.2.5"),
            (Some("0.3.6"), "0.2.5"),
        ] {
            assert_eq!(versions.of("@crosstive/audio", declared), taken);
        }
    }
}
