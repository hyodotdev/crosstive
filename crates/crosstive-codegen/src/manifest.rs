//! The one place that says which directories hold modules and where each
//! generated file goes. No other list of generated paths exists.

use crosstive_ir::Module;

use crate::abi::{native_name, prefix};
use crate::views::container_name;

/// Globs, relative to the repository root, whose matches are module
/// directories. A module directory has a `spec/` crate.
pub const MODULE_ROOTS: &[&str] = &["modules/*", "specs/module-spec/fixtures/*"];

/// The spec crate inside a module directory: the generator's only input.
pub const SPEC_DIR: &str = "spec";

/// IR snapshot. JSON carries no generated header.
pub const IR_SNAPSHOT: &str = "spec.ir.json";

/// TypeScript facade: types, error classes, and the module object.
pub const TS_FACADE: &str = "src/index.ts";

/// TypeScript declarations: the contract as app developers read it.
pub const TS_DECLARATIONS: &str = "types/index.d.ts";

/// Directory owned by the generator. A file here that the generator did not
/// write is stale and is removed.
pub const GENERATED_DIR: &str = "generated";

/// What React Native's autolinking reads to find the module on each platform.
pub const AUTOLINKING_CONFIG: &str = "react-native.config.js";

/// SwiftPM manifest of the module. React Native's SwiftPM autolinking reads it
/// in the module directory.
pub const SWIFT_PACKAGE: &str = "Package.swift";

/// Paths outside [`GENERATED_DIR`] that the generator owns.
pub const OWNED_FILES: &[&str] = &[
    IR_SNAPSHOT,
    TS_FACADE,
    TS_DECLARATIONS,
    AUTOLINKING_CONFIG,
    SWIFT_PACKAGE,
];

/// Extension of the files in the module directory itself that the generator
/// owns. CocoaPods requires the podspec there.
pub const OWNED_ROOT_EXTENSION: &str = "podspec";

/// C header that declares the module's C ABI.
pub fn c_header(module: &Module) -> String {
    format!("{GENERATED_DIR}/c/{}.h", prefix(module))
}

/// Header of the JSI module class. React Native's Android autolinking
/// requires the header, the class, and the module to share one name.
pub fn cpp_header(module: &Module) -> String {
    format!("{GENERATED_DIR}/cpp/{}.h", native_name(module))
}

/// Header of the Fabric component that holds the module's views. The module's
/// own header includes it, which is how Android's autolinking finds it.
pub fn cpp_view_header(module: &Module) -> String {
    format!("{GENERATED_DIR}/cpp/{}.h", container_name(module))
}

/// JSI glue: converts JavaScript values and calls the C ABI.
pub fn cpp_source(module: &Module) -> String {
    format!("{GENERATED_DIR}/cpp/{}.cpp", native_name(module))
}

/// Rust glue: implements the C ABI over the module's trait. The
/// `crosstive::glue!` macro includes this path.
pub const RUST_GLUE: &str = "generated/rust/glue.rs";

/// Swift types and the protocol a module implemented in Swift conforms to.
pub fn swift_types(module: &Module) -> String {
    format!("{GENERATED_DIR}/ios/{}.swift", module.name)
}

/// Swift bridge: implements the C ABI over the protocol.
pub fn swift_bridge(module: &Module) -> String {
    format!("{GENERATED_DIR}/ios/{}Bridge.swift", module.name)
}

/// A Kotlin file of a module implemented in Kotlin: its types and interface,
/// or its bridge.
pub fn kotlin_source(file: &str) -> String {
    format!("{GENERATED_DIR}/android/kotlin/{file}.kt")
}

/// JNI glue: implements the C ABI by calling the Kotlin bridge.
pub fn jni_source(module: &Module) -> String {
    format!("{GENERATED_DIR}/android/jni/{}Jni.cpp", module.name)
}

/// CMake target of the module's C++ code. React Native's autolinking adds it
/// to the app's native build.
pub const ANDROID_CMAKE: &str = "generated/android/CMakeLists.txt";

/// Gradle build of a module implemented in Kotlin. It sits in
/// [`GENERATED_DIR`] itself because React Native reads the `package.json`
/// one directory above the Gradle project.
pub const ANDROID_GRADLE: &str = "generated/build.gradle";

/// Podspec of the module, named after the pod.
pub fn podspec(module: &Module) -> String {
    format!("{}.{OWNED_ROOT_EXTENSION}", native_name(module))
}

/// Objective-C++ class that hands the C++ module to React Native on iOS.
pub fn ios_provider(module: &Module) -> String {
    format!("{GENERATED_DIR}/ios/{}Provider.mm", native_name(module))
}

/// Objective-C++ view that holds the module's views on iOS and tvOS.
pub fn ios_view(module: &Module) -> String {
    format!(
        "{GENERATED_DIR}/ios/{}ComponentView.mm",
        container_name(module)
    )
}

/// API reference in TypeScript terms. The documentation site shows it on the
/// module's page.
pub const API_REFERENCE: &str = "generated/reference.md";

/// Directory, relative to the module, that holds its prebuilt Rust
/// libraries. Build output, not generated source.
pub const RUST_DIST_DIR: &str = "rust/dist";

/// File name of the module's Rust static library in every prebuilt artifact.
pub fn rust_library(module: &Module) -> String {
    format!("lib{}.a", prefix(module))
}

/// XCFramework that holds the Rust static library for Apple platforms.
pub fn rust_xcframework(module: &Module) -> String {
    format!("{RUST_DIST_DIR}/{}Rust.xcframework", native_name(module))
}

/// WebAssembly build of the module for the web.
pub fn rust_wasm(module: &Module) -> String {
    format!("{RUST_DIST_DIR}/web/{}.wasm", prefix(module))
}

/// Web glue: describes the module to the web runtime in `packages/core`.
pub fn web_glue(module: &Module) -> String {
    format!("{GENERATED_DIR}/web/{}.ts", module.name)
}

/// Rust static library for one Android ABI.
pub fn rust_android_library(module: &Module, abi: &str) -> String {
    format!("{RUST_DIST_DIR}/android/{abi}/{}", rust_library(module))
}
