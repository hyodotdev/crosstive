//! Public crate for Crosstive module authors.
//!
//! A spec crate depends on this crate and nothing else. It re-exports the
//! attributes that mark a spec and the runtime types an implementation uses.

pub use crosstive_macros::{enumeration, error, module, record, view};
pub use crosstive_runtime::{Context, Create, Emitter, Json, Subscription, files};

/// Support code for generated glue. Not part of the public API.
#[doc(hidden)]
pub mod __private {
    #[cfg(target_family = "wasm")]
    pub use crosstive_runtime::web;
    pub use crosstive_runtime::{abi, wire};
}

/// Includes the generated glue that exports a Rust module to the host app.
///
/// Call it once at the root of the implementation crate. The glue expects two
/// names there: `spec`, the module's spec crate, and `Implementation`, the
/// type that implements the spec trait and [`Create`].
///
/// ```ignore
/// pub use crosstive_kv_spec as spec;
///
/// pub struct Implementation { /* ... */ }
///
/// crosstive::glue!();
/// ```
#[macro_export]
macro_rules! glue {
    () => {
        #[doc(hidden)]
        #[allow(dead_code, unused_imports, clippy::all)]
        mod __crosstive_glue {
            include!(concat!(
                env!("CARGO_MANIFEST_DIR"),
                "/../generated/rust/glue.rs"
            ));
        }
    };
}
