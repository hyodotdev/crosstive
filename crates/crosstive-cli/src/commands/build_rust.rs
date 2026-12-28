//! `crosstive build-rust`: compiles every module implemented in Rust into the
//! static libraries its podspec and CMake target link. An app that installs
//! the module needs these files and no Rust toolchain.

use std::collections::BTreeSet;
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use crosstive_codegen::workspace::{self, ModuleDir};
use crosstive_codegen::{manifest, parse_spec};
use crosstive_ir::{Module, ModuleKind};
use serde_json::json;

use crate::cli::Invocation;
use crate::output::{Failure, Outcome};

/// A slice of the XCFramework: the platform it serves, its name, and the Rust
/// targets merged into it.
type AppleSlice = (&'static str, &'static str, &'static [&'static str]);

/// A release simulator build links every architecture, so the iOS simulator
/// slice holds both. Rust has no Intel tvOS simulator target.
const APPLE_SLICES: &[AppleSlice] = &[
    ("ios", "ios", &["aarch64-apple-ios"]),
    (
        "ios",
        "ios-simulator",
        &["aarch64-apple-ios-sim", "x86_64-apple-ios"],
    ),
    ("tvos", "tvos", &["aarch64-apple-tvos"]),
    ("tvos", "tvos-simulator", &["aarch64-apple-tvos-sim"]),
];

/// Oldest iOS and tvOS the libraries run on. React Native 0.88 and
/// react-native-tvos require the same.
const APPLE_DEPLOYMENT_TARGET: &str = "15.1";

/// Android ABIs and the Rust target of each.
const ANDROID_TARGETS: &[(&str, &str)] = &[
    ("arm64-v8a", "aarch64-linux-android"),
    ("armeabi-v7a", "armv7-linux-androideabi"),
    ("x86", "i686-linux-android"),
    ("x86_64", "x86_64-linux-android"),
];

/// Rust target of the web build. WASI gives the standard library files,
/// time, and randomness, which the web runtime provides.
const WASM_TARGET: &str = "wasm32-wasip1";

/// What to build. Empty lists mean everything.
#[derive(Debug, Default)]
struct Options {
    /// Directory names of the modules to build.
    modules: Vec<String>,
    /// Platform ids to build for.
    platforms: Vec<String>,
    /// Android ABIs to build.
    android_abis: Vec<String>,
}

impl Options {
    fn builds(&self, platform: &str) -> bool {
        self.platforms.is_empty() || self.platforms.iter().any(|id| id == platform)
    }

    /// XCFramework slices to build for `module`. One XCFramework holds every
    /// Apple platform, so building either builds both.
    fn apple_slices(&self, module: &Module) -> Vec<&'static AppleSlice> {
        if !self.builds("ios") && !self.builds("tvos") {
            return Vec::new();
        }
        APPLE_SLICES
            .iter()
            .filter(|(platform, ..)| targets(module, platform))
            .collect()
    }

    /// Android ABIs to build for `module`, with the Rust target of each.
    fn android_targets(&self, module: &Module) -> Vec<&'static (&'static str, &'static str)> {
        if !targets(module, "android") || !self.builds("android") {
            return Vec::new();
        }
        ANDROID_TARGETS
            .iter()
            .filter(|(abi, _)| {
                self.android_abis.is_empty() || self.android_abis.iter().any(|id| id == abi)
            })
            .collect()
    }

    fn builds_web(&self, module: &Module) -> bool {
        targets(module, "web") && self.builds("web")
    }

    /// Every Rust target the build of `module` compiles for.
    fn rust_targets(&self, module: &Module) -> Vec<&'static str> {
        let apple = self.apple_slices(module);
        let android = self.android_targets(module);
        let web = self.builds_web(module).then_some(WASM_TARGET);
        apple
            .iter()
            .flat_map(|(.., targets)| targets.iter().copied())
            .chain(android.iter().map(|(_, target)| *target))
            .chain(web)
            .collect()
    }
}

fn targets(module: &Module, platform: &str) -> bool {
    module.platforms.iter().any(|id| id == platform)
}

pub fn command(invocation: &Invocation) -> Result<Outcome, Failure> {
    let options = Options {
        modules: invocation.list("module").to_vec(),
        platforms: invocation.list("platform").to_vec(),
        android_abis: invocation.list("android-abi").to_vec(),
    };
    let root = invocation.root();
    if workspace::discover(&root)?.is_empty() {
        return Err(Failure::new(
            "NO_MODULES",
            format!(
                "No module found under {}. An app installs the libraries from npm; `build-rust` is for the repository that holds the modules.",
                root.display()
            ),
        ));
    }
    let built =
        run(&root, &options).map_err(|error| Failure::new("BUILD_FAILED", error.to_string()))?;
    let text = format!("{} Rust modules: libraries are built.\n", built.len());
    Ok(Outcome::new(json!({ "modules": built }), text))
}

/// Builds every Rust module under `root`. Returns the directories it built.
fn run(root: &Path, options: &Options) -> io::Result<Vec<String>> {
    let mut modules = Vec::new();
    for dir in workspace::discover(root)? {
        let Ok(module) = parse_spec(&workspace::read_spec(&dir)?) else {
            return Err(io::Error::other(format!(
                "{} has spec errors. Run `bun run generate`.",
                dir.display
            )));
        };
        let crate_manifest = dir.root.join("rust/Cargo.toml");
        if module.kind != ModuleKind::Rust || !crate_manifest.is_file() {
            continue;
        }
        modules.push((dir, module, crate_manifest));
    }
    let named = |dir: &ModuleDir, name: &str| dir.root.file_name().is_some_and(|own| own == name);
    for name in &options.modules {
        if !modules.iter().any(|(dir, ..)| named(dir, name)) {
            return Err(io::Error::other(format!(
                "`{name}` is not a module implemented in Rust."
            )));
        }
    }
    modules.retain(|(dir, ..)| {
        options.modules.is_empty() || options.modules.iter().any(|name| named(dir, name))
    });
    add_rust_targets(
        &modules
            .iter()
            .flat_map(|(_, module, _)| options.rust_targets(module))
            .collect(),
    )?;
    let mut built = Vec::new();
    for (dir, module, crate_manifest) in modules {
        // Progress goes to stderr; stdout holds the result.
        eprintln!("{}: building", dir.display);
        build_module(&dir, &module, &crate_manifest, options)?;
        built.push(dir.display);
    }
    Ok(built)
}

/// Downloads the standard library of each target the active toolchain lacks.
/// rustup uses no network for a target that is already there.
fn add_rust_targets(targets: &BTreeSet<&str>) -> io::Result<()> {
    if targets.is_empty() {
        return Ok(());
    }
    let status = Command::new("rustup")
        .args(["target", "add"])
        .args(targets)
        .stdout(Stdio::null())
        .status()
        .map_err(|error| {
            io::Error::other(match error.kind() {
                io::ErrorKind::NotFound => {
                    "rustup is not installed. `build-rust` uses it to add the Rust targets it compiles for. Install it from https://rustup.rs, then run the command again.".to_owned()
                }
                _ => format!("`rustup` could not run ({error})."),
            })
        })?;
    check(status, "rustup target add")
}

fn build_module(
    dir: &ModuleDir,
    module: &Module,
    crate_manifest: &Path,
    options: &Options,
) -> io::Result<()> {
    let slices = options.apple_slices(module);
    if !slices.is_empty() {
        let framework = dir.root.join(manifest::rust_xcframework(module));
        // `xcodebuild` names the library inside the framework after its input.
        let staging = dir.root.join(manifest::RUST_DIST_DIR).join("staging");
        let mut create = Command::new("xcodebuild");
        create.arg("-create-xcframework");
        for (_, slice, rust_targets) in slices {
            let library = staging.join(slice).join(manifest::rust_library(module));
            fs::create_dir_all(staging.join(slice))?;
            let mut merge = Command::new("lipo");
            merge.arg("-create").arg("-output").arg(&library);
            for target in *rust_targets {
                merge.arg(compile(crate_manifest, target)?);
            }
            check(merge.status()?, "lipo")?;
            create.arg("-library").arg(library);
        }
        if framework.exists() {
            fs::remove_dir_all(&framework)?;
        }
        create.arg("-output").arg(&framework);
        check(create.stdout(Stdio::null()).status()?, "xcodebuild")?;
        fs::remove_dir_all(&staging)?;
    }
    for (abi, target) in options.android_targets(module) {
        let library = dir.root.join(manifest::rust_android_library(module, abi));
        copy(&compile(crate_manifest, target)?, &library)?;
    }
    if options.builds_web(module) {
        let library = dir.root.join(manifest::rust_wasm(module));
        copy(&compile_wasm(crate_manifest)?, &library)?;
    }
    Ok(())
}

/// Compiles the crate for `target` and returns its static library, stripped.
fn compile(crate_manifest: &Path, target: &str) -> io::Result<PathBuf> {
    let mut cargo = Command::new("cargo");
    cargo
        .args(["build", "--release", "--locked", "--message-format=json"])
        .args(["--config", &remap_paths(crate_manifest)?])
        .arg("--target")
        .arg(target)
        .arg("--manifest-path")
        .arg(crate_manifest)
        .env("IPHONEOS_DEPLOYMENT_TARGET", APPLE_DEPLOYMENT_TARGET)
        .env("TVOS_DEPLOYMENT_TARGET", APPLE_DEPLOYMENT_TARGET);
    let library = artifact(cargo, "a")?.ok_or_else(|| {
        io::Error::other(format!(
            "{} built no static library. Add `crate-type = [\"staticlib\", \"lib\"]` to its `[lib]` section.",
            crate_manifest.display()
        ))
    })?;
    strip(&library)
}

/// Writes a copy of `library` without the debug info and LLVM bitcode that the
/// prebuilt standard library carries, which leaves about a sixth of its size.
/// Returns the copy.
fn strip(library: &Path) -> io::Result<PathBuf> {
    let output = Command::new("rustc")
        .args(["--print", "target-libdir"])
        .output()?;
    check(output.status, "rustc")?;
    let libdir = PathBuf::from(String::from_utf8_lossy(&output.stdout).trim());
    // The `llvm-tools` component of rust-toolchain.toml; it reads ELF and Mach-O.
    let llvm_strip = libdir.with_file_name("bin").join("llvm-strip");
    let stripped = library.with_extension("stripped.a");
    let status = Command::new(&llvm_strip)
        .arg("--strip-debug")
        .args(["--remove-section=.llvmbc", "--remove-section=.llvmcmd"])
        .args([
            "--remove-section=__LLVM,__bitcode",
            "--remove-section=__LLVM,__cmdline",
        ])
        .arg("-o")
        .arg(&stripped)
        .arg(library)
        .status()
        .map_err(|error| {
            io::Error::other(format!(
                "{} could not run ({error}). Run `rustup component add llvm-tools`.",
                llvm_strip.display()
            ))
        })?;
    check(status, "llvm-strip")?;
    Ok(stripped)
}

/// Compiles the crate into one WebAssembly module for the web, optimized for
/// size since every page downloads it.
fn compile_wasm(crate_manifest: &Path) -> io::Result<PathBuf> {
    let mut cargo = Command::new("cargo");
    cargo
        .args(["rustc", "--release", "--locked", "--message-format=json"])
        .args(["--lib", "--crate-type", "cdylib", "--target", WASM_TARGET])
        .args(["--config", "profile.release.opt-level='z'"])
        .args(["--config", "profile.release.strip=true"])
        .args(["--config", &remap_paths(crate_manifest)?])
        .arg("--manifest-path")
        .arg(crate_manifest);
    artifact(cargo, "wasm")?.ok_or_else(|| {
        io::Error::other(format!(
            "{} built no WebAssembly module.",
            crate_manifest.display()
        ))
    })
}

/// Cargo `--config` that shortens the paths a library keeps for panic messages,
/// so it does not publish the builder's home directory: `cargo/` for the Cargo
/// home, and the module's name for its directory, from which the generated glue
/// is included. Rust's own library paths are already `/rustc/<commit>/`.
fn remap_paths(crate_manifest: &Path) -> io::Result<String> {
    let cargo_home = std::env::var_os("CARGO_HOME")
        .map(PathBuf::from)
        .or_else(|| std::env::home_dir().map(|home| home.join(".cargo")))
        .unwrap_or_default();
    let mut flags = vec![format!(
        "--remap-path-prefix={}=cargo",
        cargo_home.display()
    )];
    let crate_manifest = std::path::absolute(crate_manifest)?;
    if let Some(module) = crate_manifest.parent().and_then(Path::parent)
        && let Some(name) = module.file_name()
    {
        flags.push(format!(
            "--remap-path-prefix={}={}",
            module.display(),
            name.display()
        ));
    }
    Ok(format!("build.rustflags={flags:?}"))
}

/// Runs `cargo` and returns the last file with `extension` it reports: the
/// crate's own, since its dependencies build first.
fn artifact(mut cargo: Command, extension: &str) -> io::Result<Option<PathBuf>> {
    let output = cargo.stderr(Stdio::inherit()).output()?;
    check(output.status, "cargo")?;
    Ok(String::from_utf8_lossy(&output.stdout)
        .lines()
        .filter_map(|line| serde_json::from_str::<serde_json::Value>(line).ok())
        .filter(|message| message["reason"] == "compiler-artifact")
        .flat_map(|message| message["filenames"].as_array().cloned().unwrap_or_default())
        .filter_map(|file| file.as_str().map(PathBuf::from))
        .rfind(|file| file.extension().is_some_and(|e| e == extension)))
}

fn copy(from: &Path, to: &Path) -> io::Result<()> {
    if let Some(parent) = to.parent() {
        fs::create_dir_all(parent)?;
    }
    fs::copy(from, to).map(drop)
}

fn check(status: std::process::ExitStatus, tool: &str) -> io::Result<()> {
    if status.success() {
        Ok(())
    } else {
        Err(io::Error::other(format!("`{tool}` failed.")))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cli;

    /// The parser checks `--platform` and `--android-abi` against these lists.
    #[test]
    fn the_flag_choices_are_what_this_command_builds() {
        let platforms: Vec<&str> = crosstive_ir::PLATFORMS.iter().map(|p| p.id).collect();
        assert_eq!(cli::PLATFORMS, platforms);
        let abis: Vec<&str> = ANDROID_TARGETS.iter().map(|(abi, _)| *abi).collect();
        assert_eq!(cli::ANDROID_ABIS, abis);
    }

    #[test]
    fn a_library_does_not_name_the_directory_it_was_built_in() {
        let config = remap_paths(Path::new("/home/me/app/modules/kv/rust/Cargo.toml")).unwrap();
        assert!(config.contains("--remap-path-prefix=/home/me/app/modules/kv=kv"));
    }

    #[test]
    fn a_build_needs_only_the_targets_it_compiles_for() {
        let echo = include_str!("../../../../specs/module-spec/fixtures/echo/spec.ir.json");
        let mut module: Module = serde_json::from_str(echo).unwrap();
        let needs = |module: &Module, platforms: &[&str], abis: &[&str]| {
            let list = |ids: &[&str]| ids.iter().map(ToString::to_string).collect();
            Options {
                modules: Vec::new(),
                platforms: list(platforms),
                android_abis: list(abis),
            }
            .rust_targets(module)
        };

        module.platforms = vec!["android".into(), "ios".into(), "web".into()];
        assert_eq!(
            needs(&module, &["android"], &["arm64-v8a"]),
            ["aarch64-linux-android"]
        );
        assert_eq!(needs(&module, &["web"], &[]), ["wasm32-wasip1"]);
        let ios = [
            "aarch64-apple-ios",
            "aarch64-apple-ios-sim",
            "x86_64-apple-ios",
        ];
        assert_eq!(needs(&module, &["ios"], &[]), ios);
        assert_eq!(needs(&module, &[], &[]).len(), 8);

        module.platforms.push("tvos".into());
        assert_eq!(needs(&module, &["ios"], &[]).len(), 5);
        assert_eq!(needs(&module, &[], &[]).len(), 10);
    }
}
