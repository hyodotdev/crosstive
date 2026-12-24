//! Runtime support linked into every Rust module implementation.
//!
//! Generated glue calls into this crate; module authors use [`Context`],
//! [`Emitter`], [`Subscription`], [`Json`], and [`Create`] through the `crosstive`
//! crate. Nothing here exports an unmangled symbol, so several modules can be
//! linked into one app.

pub mod abi;
mod events;
pub mod files;
mod json;
#[cfg(target_family = "wasm")]
pub mod web;
pub mod wire;

pub use events::{Emitter, Subscription};
pub use json::Json;

use std::path::{Path, PathBuf};

/// What the host app gives a module when it is created.
#[derive(Debug, Clone)]
pub struct Context {
    data_dir: PathBuf,
    cache_dir: PathBuf,
}

impl Context {
    pub fn new(data_dir: impl Into<PathBuf>, cache_dir: impl Into<PathBuf>) -> Self {
        Self {
            data_dir: data_dir.into(),
            cache_dir: cache_dir.into(),
        }
    }

    /// Directory for files that must survive app restarts.
    pub fn data_dir(&self) -> &Path {
        &self.data_dir
    }

    /// Directory the system may clear at any time.
    pub fn cache_dir(&self) -> &Path {
        &self.cache_dir
    }
}

/// Builds a module's single instance the first time JavaScript uses it.
pub trait Create: Sized {
    /// Returns the instance, or a message JavaScript receives as an error.
    fn create(context: &Context) -> Result<Self, String>;
}
