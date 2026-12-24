//! Android packaging: the CMake target the app builds and the Gradle library
//! of a module implemented in Kotlin.

use std::fmt::Write;

use crosstive_ir::{Module, ModuleKind};

use super::targets;
use crate::abi::native_name;
use crate::lang::Generate;
use crate::lang::kotlin::package;
use crate::views::{container_name, drawn_on};
use crate::{GENERATED_NOTICE, Output, manifest};

pub struct Android;

/// The platform this plugin packages for. The C++ module builds here even when
/// the module skips Android: its members then answer for a missing one, and no
/// implementation is linked.
const PLATFORM: &str = "android";

/// Gradle project of the Kotlin runtime: the name React Native's autolinking
/// gives the `crosstive` package.
const RUNTIME_PROJECT: &str = ":crosstive";

/// Whether the module has an Android implementation of this kind.
fn implemented_in(module: &Module, kind: ModuleKind) -> bool {
    targets(module, PLATFORM) && module.kind == kind
}

fn cmake(module: &Module) -> String {
    let name = native_name(module);
    let mut out = String::new();
    writeln!(
        out,
        "# {GENERATED_NOTICE}\n#\n\
         # Builds the `{}` module into the app's native library. React Native's\n\
         # autolinking adds this directory and links the target.\n\
         cmake_minimum_required(VERSION 3.13)\n\n\
         set(MODULE_ROOT ${{CMAKE_CURRENT_SOURCE_DIR}}/../..)\n\n\
         # The `crosstive` package holds the C++ runtime headers.\n\
         execute_process(\n  \
         COMMAND node --print \"require('path').dirname(require.resolve('crosstive/package.json', {{paths: [process.argv[1]]}}))\" ${{PROJECT_ROOT_DIR}}\n  \
         OUTPUT_VARIABLE CROSSTIVE_DIR\n  \
         OUTPUT_STRIP_TRAILING_WHITESPACE\n  \
         RESULT_VARIABLE CROSSTIVE_NOT_FOUND)\n\
         if(CROSSTIVE_NOT_FOUND)\n  \
         message(FATAL_ERROR \"{name}: could not find the `crosstive` package from ${{PROJECT_ROOT_DIR}}. Add it to the app's dependencies.\")\n\
         endif()\n",
        module.name
    )
    .unwrap();
    writeln!(out, "add_library({name} STATIC").unwrap();
    writeln!(out, "  ${{MODULE_ROOT}}/{}", manifest::cpp_source(module)).unwrap();
    if implemented_in(module, ModuleKind::Platform) {
        writeln!(out, "  ${{MODULE_ROOT}}/{}", manifest::jni_source(module)).unwrap();
    }
    out.push_str(")\n");
    writeln!(
        out,
        "target_include_directories({name}\n  \
         PUBLIC ${{MODULE_ROOT}}/generated/cpp ${{CROSSTIVE_DIR}}/cpp\n  \
         PRIVATE ${{MODULE_ROOT}}/generated/c)\n\
         target_link_libraries({name} fbjni jsi reactnative)\n\
         target_compile_reactnative_options({name} PRIVATE)"
    )
    .unwrap();
    if implemented_in(module, ModuleKind::Rust) {
        writeln!(
            out,
            "\n# Built by `bun run build:rust`.\n\
             add_library({name}Rust STATIC IMPORTED)\n\
             set_target_properties({name}Rust PROPERTIES\n  \
             IMPORTED_LOCATION ${{MODULE_ROOT}}/{})\n\
             target_link_libraries({name} {name}Rust)",
            manifest::rust_android_library(module, "${ANDROID_ABI}")
        )
        .unwrap();
    }
    out
}

fn gradle(module: &Module) -> String {
    format!(
        "// {GENERATED_NOTICE}\n\
         //\n\
         // Android library of the `{name}` module: the Kotlin implementation in\n\
         // `android/` and the generated bridge. The app builds the C++ part.\n\
         apply plugin: 'com.android.library'\n\
         apply plugin: 'org.jetbrains.kotlin.android'\n\
         apply plugin: 'com.facebook.react'\n\n\
         // Build output stays out of the generated directory.\n\
         layout.buildDirectory = file('../build/android')\n\n\
         android {{\n    \
         namespace '{namespace}'\n    \
         compileSdk rootProject.ext.compileSdkVersion\n\n    \
         defaultConfig {{\n        minSdk rootProject.ext.minSdkVersion\n        \
         // Rules a shrunk release build of the app needs for the implementation.\n        \
         if (file('../android/consumer-rules.pro').exists()) {{\n            \
         consumerProguardFiles '../android/consumer-rules.pro'\n        }}\n    }}\n\n    \
         sourceSets.main {{\n        \
         kotlin.srcDirs = ['android/kotlin', '../android']\n        \
         // Permissions and components the implementation declares.\n        \
         if (file('../android/AndroidManifest.xml').exists()) {{\n            \
         manifest.srcFile '../android/AndroidManifest.xml'\n        }}\n        \
         // Resources the implementation ships.\n        \
         if (file('../android/res').exists()) {{\n            \
         res.srcDirs = ['../android/res']\n        }}\n    }}\n}}\n\n\
         dependencies {{\n    \
         implementation 'com.facebook.react:react-android'\n    \
         implementation project('{RUNTIME_PROJECT}')\n}}\n\n\
         // Dependencies the implementation adds.\n\
         if (file('../android/dependencies.gradle').exists()) {{\n    \
         apply from: '../android/dependencies.gradle'\n}}\n",
        name = module.name,
        namespace = package(module),
    )
}

fn react_package(module: &Module) -> String {
    let name = &module.name;
    let (imports, provides, managers) = if drawn_on(module, PLATFORM) {
        (
            "import com.facebook.react.uimanager.ViewManager\n\
             import io.github.hyodotdev.crosstive.ContainerViewManager\n",
            "the package provides only the container of the module's views",
            format!(
                "\n\n    \
                 override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =\n        \
                 listOf(ContainerViewManager(\"{}\", {name}Bridge.views))",
                container_name(module)
            ),
        )
    } else {
        ("", "the package provides nothing", String::new())
    };
    format!(
        "// {GENERATED_NOTICE}\n\n\
         package {}\n\n\
         import com.facebook.react.BaseReactPackage\n\
         import com.facebook.react.bridge.NativeModule\n\
         import com.facebook.react.bridge.ReactApplicationContext\n\
         import com.facebook.react.module.model.ReactModuleInfoProvider\n\
         {imports}\n\
         /**\n \
         * Lets React Native's autolinking find this library. The module itself is\n \
         * C++, so {provides}.\n \
         */\n\
         class {name}Package : BaseReactPackage() {{\n    \
         override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? = null\n\n    \
         override fun getReactModuleInfoProvider() = ReactModuleInfoProvider {{ emptyMap() }}{managers}\n}}\n",
        package(module),
    )
}

/// This platform's entry in `react-native.config.js`.
pub(crate) fn autolinking(module: &Module) -> String {
    let name = native_name(module);
    let mut out = format!(
        "      android: {{\n        \
         sourceDir: '{}',\n        \
         cxxModuleCMakeListsModuleName: '{name}',\n        \
         cxxModuleCMakeListsPath: 'android/CMakeLists.txt',\n        \
         cxxModuleHeaderName: '{name}',\n",
        manifest::GENERATED_DIR
    );
    if implemented_in(module, ModuleKind::Platform) {
        // The Gradle library's build output, where React Native's codegen writes.
        out.push_str(
            "        cmakeListsPath: '../build/android/generated/source/codegen/jni/CMakeLists.txt',\n",
        );
    }
    if drawn_on(module, PLATFORM) {
        // Declared in the module's header, which the app's native build includes.
        writeln!(
            out,
            "        componentDescriptors: ['{}ComponentDescriptor'],",
            container_name(module)
        )
        .unwrap();
    }
    out.push_str("      },\n");
    out
}

impl Generate for Android {
    fn id(&self) -> &'static str {
        PLATFORM
    }

    fn generate(&self, module: &Module) -> Vec<Output> {
        let mut outputs = vec![Output {
            path: manifest::ANDROID_CMAKE.to_owned(),
            content: cmake(module),
        }];
        if implemented_in(module, ModuleKind::Platform) {
            outputs.push(Output {
                path: manifest::ANDROID_GRADLE.to_owned(),
                content: gradle(module),
            });
            outputs.push(Output {
                path: manifest::kotlin_source(&format!("{}Package", module.name)),
                content: react_package(module),
            });
        }
        outputs
    }
}
