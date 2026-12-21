//! What a module's implementation needs from the app's native projects, beside
//! the permissions its spec declares: `ios` and `android` in
//! `crosstive-module.json`.

use std::collections::BTreeMap;
use std::fs;
use std::io;
use std::path::Path;

use serde::Deserialize;

/// Holds a module's status and its native needs.
pub const DECLARATION_FILE: &str = "crosstive-module.json";

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub struct Declaration {
    /// `spec` or `implemented`.
    pub status: Option<String>,
    /// Creates the module when the app starts instead of at its first use.
    pub starts_at_launch: bool,
    pub ios: IosNeeds,
    pub android: AndroidNeeds,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub struct IosNeeds {
    /// Swift packages the implementation imports.
    pub packages: Vec<SwiftPackage>,
    /// URL schemes that return to the app. `${Key}` is the text of that
    /// `ios.infoPlist` key.
    pub url_schemes: Vec<String>,
    /// Schemes of other apps the module looks for.
    pub queried_schemes: Vec<String>,
    /// Fixed `Info.plist` entries the implementation relies on.
    pub info_plist: BTreeMap<String, serde_json::Value>,
}

/// A Swift package from a Git repository.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SwiftPackage {
    pub url: String,
    /// Oldest version; any later one of the same major version also fits.
    pub version: String,
    pub products: Vec<String>,
}

impl SwiftPackage {
    /// The name SwiftPM gives the package: the last part of its URL.
    pub fn identity(&self) -> &str {
        let last = self.url.trim_end_matches('/').rsplit('/').next();
        last.unwrap_or(&self.url).trim_end_matches(".git")
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(default, rename_all = "camelCase", deny_unknown_fields)]
pub struct AndroidNeeds {
    /// Names the app must set in `android.values`, which the module's
    /// manifest reads as `${name}`.
    pub values: Vec<String>,
    /// `https://` Maven repositories that hold the module's dependencies.
    pub maven_repositories: Vec<String>,
    /// String resources every build fills with an ID of its own.
    pub build_ids: Vec<String>,
}

impl Declaration {
    /// Reads the declaration of the module in `root`; one without the file
    /// needs nothing.
    pub fn read(root: &Path) -> io::Result<Self> {
        match fs::read_to_string(root.join(DECLARATION_FILE)) {
            Ok(text) => serde_json::from_str(&text).map_err(|error| {
                io::Error::new(
                    io::ErrorKind::InvalidData,
                    format!("{}: {error}", root.join(DECLARATION_FILE).display()),
                )
            }),
            Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(Self::default()),
            Err(error) => Err(error),
        }
    }
}
