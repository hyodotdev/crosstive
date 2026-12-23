//! What a command returns, and how it becomes stdout and an exit code.

use std::io;
use std::path::Path;

use serde_json::{Value, json};

/// Exit code for a failure, a `doctor` error, or `--check` drift.
pub const EXIT_FAILURE: u8 = 1;
/// Exit code for an unknown command or flag, or input that fails its schema.
pub const EXIT_INVALID_USAGE: u8 = 2;
/// Exit code for a destructive action requested without `--yes`.
pub const EXIT_CONFIRMATION_REQUIRED: u8 = 3;

/// Every exit code and what it means, for `schema`, the README, and the docs.
pub const EXIT_CODES: &[(u8, &str)] = &[
    (
        0,
        "Success. For `doctor`: no error-level finding. For `--check`: no change needed.",
    ),
    (
        EXIT_FAILURE,
        "Failure. For `doctor`: at least one error-level finding. For `--check`: a file would change.",
    ),
    (
        EXIT_INVALID_USAGE,
        "Invalid usage: an unknown command or flag, or input that fails its schema.",
    ),
    (
        EXIT_CONFIRMATION_REQUIRED,
        "Confirmation required: a destructive action was requested without `--yes`.",
    ),
];

/// A command that ran to completion.
#[derive(Debug)]
pub struct Outcome {
    /// The `data` of the `--json` envelope.
    pub data: Value,
    /// What a person reads on stdout.
    pub text: String,
    /// True when the command ran but its verdict is a failure: `doctor`
    /// found an error, or `--check` found drift. The exit code is 1.
    pub failed: bool,
}

impl Outcome {
    pub fn new(data: Value, text: impl Into<String>) -> Self {
        Self {
            data,
            text: text.into(),
            failed: false,
        }
    }

    pub fn failed(mut self, failed: bool) -> Self {
        self.failed = failed;
        self
    }

    pub fn exit_code(&self) -> u8 {
        if self.failed { EXIT_FAILURE } else { 0 }
    }

    pub fn envelope(&self) -> Value {
        json!({ "ok": true, "data": self.data })
    }
}

/// A command that could not do its work.
#[derive(Debug)]
pub struct Failure {
    /// Stable `UPPER_SNAKE_CASE` identifier scripts match on.
    pub code: &'static str,
    /// For people; may change between versions.
    pub message: String,
    pub exit: u8,
}

impl Failure {
    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
            exit: EXIT_FAILURE,
        }
    }

    pub fn usage(message: impl Into<String>) -> Self {
        Self {
            code: "INVALID_USAGE",
            message: message.into(),
            exit: EXIT_INVALID_USAGE,
        }
    }

    pub fn confirmation(message: impl Into<String>) -> Self {
        Self {
            code: "CONFIRMATION_REQUIRED",
            message: message.into(),
            exit: EXIT_CONFIRMATION_REQUIRED,
        }
    }

    /// A file or directory that could not be read, written, or removed.
    pub fn io(path: &Path, error: &io::Error) -> Self {
        Self::new("IO_ERROR", format!("{}: {error}.", path.display()))
    }

    pub fn envelope(&self) -> Value {
        json!({ "ok": false, "error": { "code": self.code, "message": self.message } })
    }
}

impl From<io::Error> for Failure {
    fn from(error: io::Error) -> Self {
        Self::new("IO_ERROR", error.to_string())
    }
}

/// Every error code a command can return, for `schema`, the README, and the docs.
pub const ERROR_CODES: &[(&str, &str)] = &[
    (
        "INVALID_USAGE",
        "Unknown command or flag, a missing value, or a value outside the allowed set. Exit code 2.",
    ),
    (
        "CONFIRMATION_REQUIRED",
        "A destructive action was requested without `--yes`. Exit code 3.",
    ),
    ("CONFIG_NOT_FOUND", "The project has no `crosstive.json`."),
    (
        "CONFIG_INVALID",
        "`crosstive.json` is not valid JSON, has an unknown key, or holds a value that breaks its rule.",
    ),
    (
        "DEPENDENCIES_NOT_INSTALLED",
        "A dependency in `package.json` is not in `node_modules`, so installed modules cannot be read.",
    ),
    (
        "UPDATES_KEY",
        "The private key of the app's updates is missing, is not one, or does not belong to `updates.publicKey`.",
    ),
    (
        "UPDATES_RUNTIME",
        "The app's native code is not the one `updates export --runtime` names, so installed apps cannot run the update.",
    ),
    (
        "MODULE_UNKNOWN",
        "`add` was given a name that is not an official module.",
    ),
    (
        "MODULE_INVALID",
        "An installed module's `spec.ir.json` is not a module IR this CLI version reads, or its `crosstive-module.json` breaks a rule.",
    ),
    (
        "IOS_INFO_PLIST_KEY_MISSING",
        "An installed module needs an `Info.plist` key that `ios.infoPlist` in `crosstive.json` does not set.",
    ),
    (
        "ANDROID_VALUE_MISSING",
        "An installed module needs a value that `android.values` in `crosstive.json` does not set.",
    ),
    (
        "NATIVE_DIR_NOT_MANAGED",
        "`ios/` or `android/` exists but Crosstive did not create it.",
    ),
    (
        "MODULE_EXISTS",
        "`module new` found the module directory already there.",
    ),
    (
        "NO_MODULES",
        "No module directory with a `spec/` crate exists under the root.",
    ),
    (
        "SPEC_INVALID",
        "A module spec has errors; the message lists each with its file and line.",
    ),
    ("BUILD_FAILED", "`build-rust` could not build a library."),
    (
        "COMMAND_FAILED",
        "`run` started a tool that failed or could not start; the tool's own output says why.",
    ),
    (
        "NO_PROJECT",
        "`doctor` found neither a React Native app nor a repository with `modules/`.",
    ),
    ("IO_ERROR", "A file could not be read or written."),
    (
        // Returned by the npm launcher, before any binary runs.
        "BINARY_NOT_FOUND",
        "The npm launcher found no prebuilt binary for this operating system and CPU.",
    ),
];
