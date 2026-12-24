//! Packaging plugins. Each writes the build files that make a module an
//! installable React Native library on one platform.
//!
//! To add a platform: add its row to `crosstive_ir::PLATFORMS`, add a host
//! adapter under `packages/core/cpp/crosstive/host/`, write its packaging
//! plugin here, and register it in [`plugins`]. A module implemented per
//! platform also needs a language plugin in `lang/` that implements the
//! module's C ABI.

use crosstive_ir::Module;

use crate::lang::Generate;
use crate::{Declaration, GENERATED_NOTICE, Output, manifest};

pub mod android;
pub mod ios;

/// Every registered packaging plugin.
pub fn plugins(declaration: &Declaration) -> Vec<Box<dyn Generate>> {
    vec![
        Box::new(Autolinking),
        Box::new(android::Android),
        Box::new(ios::Ios {
            packages: declaration.ios.packages.clone(),
        }),
    ]
}

/// Writes `react-native.config.js`: the entry per platform that tells React
/// Native's autolinking where the module's native code is. CocoaPods finds the
/// podspec on its own, so Apple platforms need none.
struct Autolinking;

impl Generate for Autolinking {
    fn id(&self) -> &'static str {
        "autolinking"
    }

    fn generate(&self, module: &Module) -> Vec<Output> {
        let content = format!(
            "// {GENERATED_NOTICE}\nmodule.exports = {{\n  dependency: {{\n    platforms: {{\n{}    }},\n  }},\n}};\n",
            android::autolinking(module),
        );
        vec![Output {
            path: manifest::AUTOLINKING_CONFIG.to_owned(),
            content,
        }]
    }
}

/// Whether `module` targets the platform with this id.
pub(crate) fn targets(module: &Module, platform: &str) -> bool {
    module.platforms.iter().any(|id| id == platform)
}
