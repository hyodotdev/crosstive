//! `crosstive module new`: scaffolds a module with one working member, so
//! the author starts from files that already generate and build.

use std::fs;
use std::path::Path;

use crosstive_codegen::workspace;
use serde_json::json;

use crate::cli::Invocation;
use crate::output::{Failure, Outcome};
use crate::template;

/// Root `Cargo.toml` for a repository that has none.
const WORKSPACE_MANIFEST: &str = "\
[workspace]
resolver = \"3\"
members = [\"modules/*/spec\", \"modules/*/rust\"]

[workspace.package]
edition = \"2024\"
license = \"MIT\"
publish = false
";

/// Trait names that clash with what the scaffold's Rust code has in scope.
const RESERVED: &[&str] = &[
    "Box",
    "Context",
    "Create",
    "Err",
    "Implementation",
    "None",
    "Ok",
    "Option",
    "Result",
    "Self",
    "Some",
    "String",
    "Vec",
];

/// `secure-store`: lowercase words joined by single hyphens.
fn is_module_name(name: &str) -> bool {
    name.starts_with(|c: char| c.is_ascii_lowercase())
        && name.split('-').all(|word| {
            !word.is_empty()
                && word
                    .chars()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
        })
}

/// The scaffold's files, relative to the repository root.
fn files(root: &Path, name: &str, kind: &str) -> Vec<(String, String)> {
    let snake = name.replace('-', "_");
    let pascal = crosstive_codegen::names::pascal(&snake);
    let lower = pascal.to_ascii_lowercase();
    let module = format!("modules/{name}");
    // Inside the crosstive repository the crates are path dependencies.
    let (runtime, inherited) = if root.join("crates/crosstive/Cargo.toml").is_file() {
        (
            format!(
                "{{ version = \"{}\", path = \"../../../crates/crosstive\" }}",
                env!("CARGO_PKG_VERSION")
            ),
            "edition.workspace = true\nlicense.workspace = true\nrepository.workspace = true\npublish.workspace = true",
        )
    } else {
        (
            format!("\"{}\"", template::runtime_version()),
            "edition.workspace = true\nlicense.workspace = true\npublish.workspace = true",
        )
    };
    let implemented_in = if kind == "rust" {
        "Rust"
    } else {
        "Swift and Kotlin, and in TypeScript on the web"
    };

    let mut files = vec![
        (
            format!("{module}/spec/Cargo.toml"),
            format!(
                "[package]\nname = \"crosstive-{name}-spec\"\nversion = \"0.0.0\"\ndescription = \"Spec of the {pascal} module: declarations only.\"\n{inherited}\n\n[dependencies]\ncrosstive = {runtime}\n"
            ),
        ),
        (
            format!("{module}/spec/src/lib.rs"),
            format!(
                "//! Spec of the {pascal} module: declarations only.\n\n/// Describe what the module does in one line.\n#[crosstive::module(name = \"{pascal}\", kind = \"{kind}\")]\npub trait {pascal} {{\n    /// Returns a greeting for `name`.\n    fn greet(&self, name: String) -> String;\n}}\n"
            ),
        ),
        (
            format!("{module}/crosstive-module.json"),
            "{\n  \"status\": \"spec\"\n}\n".to_owned(),
        ),
        (
            format!("{module}/package.json"),
            package_json(name, &pascal, kind),
        ),
        (
            format!("{module}/README.md"),
            format!(
                "# @crosstive/{name}\n\nDescribe what the module does, in one or two sentences.\n\n```ts\nimport {{ {pascal} }} from \"@crosstive/{name}\";\n\n{pascal}.greet(\"Ada\"); // \"Hello, Ada!\"\n```\n\n## Install\n\n```bash\nnpx crosstive add {name}\n```\n\nDescribe what the module needs from the app, and where the platforms differ.\nEvery member, type, and error code is in\n[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/{name}/generated/reference.md),\nwhich is generated from the module's Rust spec.\n"
            ),
        ),
        (
            format!("{module}/AGENTS.md"),
            format!(
                "# {pascal} Module Notes\n\nThis file holds what is specific to {pascal}: decisions a reader cannot see\nin the code, limits of the platform APIs, and how to verify a change.\n\n- **Implemented in {implemented_in}.**\n  The spec in `spec/` is approved before the implementation changes.\n- **Verify:** `bun run generate:check`, then the module's conformance\n  suite on a device.\n"
            ),
        ),
        (
            format!("packages/conformance/suites/{name}.json"),
            format!(
                "{{\n  \"module\": \"{pascal}\",\n  \"cases\": [\n    {{\n      \"name\": \"greet returns a greeting for the name\",\n      \"steps\": [\n        {{\n          \"call\": \"greet\",\n          \"args\": [\"Ada\"],\n          \"returns\": \"Hello, Ada!\"\n        }}\n      ]\n    }}\n  ]\n}}\n"
            ),
        ),
    ];
    if kind == "rust" {
        files.extend([
            (
                format!("{module}/rust/Cargo.toml"),
                format!(
                    "[package]\nname = \"crosstive-{name}\"\nversion = \"0.0.0\"\ndescription = \"Rust implementation of the {pascal} module.\"\n{inherited}\n\n[lib]\ncrate-type = [\"staticlib\", \"lib\"]\n\n[dependencies]\ncrosstive = {runtime}\ncrosstive-{name}-spec = {{ version = \"0.0.0\", path = \"../spec\" }}\n"
                ),
            ),
            (
                format!("{module}/rust/src/lib.rs"),
                format!(
                    "//! Rust implementation of the {pascal} module.\n\nuse crosstive::{{Context, Create}};\n\npub use crosstive_{snake}_spec as spec;\nuse spec::{pascal};\n\ncrosstive::glue!();\n\npub struct Implementation;\n\nimpl Create for Implementation {{\n    fn create(_context: &Context) -> Result<Self, String> {{\n        Ok(Self)\n    }}\n}}\n\nimpl {pascal} for Implementation {{\n    fn greet(&self, name: String) -> String {{\n        format!(\"Hello, {{name}}!\")\n    }}\n}}\n"
                ),
            ),
            (
                format!("{module}/rust/tests/{snake}.rs"),
                format!(
                    "//! Calls every member of the {pascal} module.\n\nuse crosstive::{{Context, Create}};\nuse crosstive_{snake}::Implementation;\nuse crosstive_{snake}::spec::{pascal};\n\n#[test]\nfn greet_returns_a_greeting() {{\n    let module = Implementation::create(&Context::new(\"unused\", \"unused\"))\n        .expect(\"the module is created\");\n    assert_eq!(module.greet(\"Ada\".into()), \"Hello, Ada!\");\n}}\n"
                ),
            ),
        ]);
    } else {
        files.extend([
            (
                format!("{module}/ios/{pascal}Module.swift"),
                format!(
                    "import Foundation\n\n/// The Swift implementation of the {pascal} module.\nfinal class {pascal}Module: {pascal}Spec {{\n    init() {{}}\n\n    func greet(name: String) -> String {{ \"Hello, \\(name)!\" }}\n}}\n"
                ),
            ),
            (
                format!("{module}/android/{pascal}Module.kt"),
                format!(
                    "package io.github.hyodotdev.crosstive.{lower}\n\n/** The Kotlin implementation of the {pascal} module. */\nclass {pascal}Module : {pascal}Spec {{\n    override fun greet(name: String) = \"Hello, $name!\"\n}}\n"
                ),
            ),
            (
                format!("{module}/web/index.ts"),
                format!(
                    "// The TypeScript implementation of the {pascal} module on the web.\n\nexport const greet = (name: string): string => `Hello, ${{name}}!`;\n"
                ),
            ),
        ]);
    }
    files
}

/// The module's `package.json`. `files` is what npm publishes: an app needs
/// the generated bindings and the implementation, never the spec crate.
fn package_json(name: &str, pascal: &str, kind: &str) -> String {
    let implementation = if kind == "rust" {
        "\"rust/dist\""
    } else {
        "\"ios\",\n    \"android\",\n    \"web\""
    };
    let runtime = template::runtime_version();
    format!(
        r#"{{
  "name": "@crosstive/{name}",
  "version": "{runtime}",
  "description": "Describe the module in one line.",
  "license": "MIT",
  "author": "hyodotdev",
  "homepage": "https://crosstive.hyo.dev/modules/{name}",
  "repository": {{
    "type": "git",
    "url": "git+https://github.com/hyodotdev/crosstive.git",
    "directory": "modules/{name}"
  }},
  "bugs": "https://github.com/hyodotdev/crosstive/issues",
  "keywords": [
    "react-native",
    "crosstive",
    "{name}",
    "ios",
    "android"
  ],
  "main": "src/index.ts",
  "types": "types/index.d.ts",
  "files": [
    "src",
    "types",
    "generated",
    {implementation},
    "*.podspec",
    "Package.swift",
    "react-native.config.js",
    "spec.ir.json",
    "crosstive-module.json"
  ],
  "peerDependencies": {{
    "crosstive": "{runtime}",
    "react-native": ">=0.88.0"
  }},
  "codegenConfig": {{
    "name": "Crosstive{pascal}Spec",
    "type": "modules",
    "jsSrcsDir": "src",
    "ios": {{
      "modulesProvider": {{
        "Crosstive{pascal}": "Crosstive{pascal}Provider"
      }}
    }}
  }}
}}
"#
    )
}

pub fn run(invocation: &Invocation) -> Result<Outcome, Failure> {
    let root = invocation.root();
    let name = invocation.positionals()[0].as_str();
    let kind = invocation
        .value("kind")
        .expect("the parser requires --kind");
    if !is_module_name(name) {
        return Err(Failure::usage(format!(
            "A module name is lowercase words joined by hyphens, like `secure-store`. Got `{name}`."
        )));
    }
    let pascal = crosstive_codegen::names::pascal(&name.replace('-', "_"));
    if RESERVED.contains(&pascal.as_str()) {
        return Err(Failure::usage(format!(
            "`{name}` makes a trait named `{pascal}`, which the module's own Rust code already uses. Choose another name."
        )));
    }
    let directory = root.join("modules").join(name);
    if directory.exists() {
        return Err(Failure::new(
            "MODULE_EXISTS",
            format!("{} already exists.", directory.display()),
        ));
    }

    let mut written = Vec::new();
    let mut scaffold = files(&root, name, kind);
    if !root.join("Cargo.toml").exists() {
        scaffold.push(("Cargo.toml".to_owned(), WORKSPACE_MANIFEST.to_owned()));
    }
    // The conformance suite is outside the module directory. Checked before
    // anything is written, so a refusal leaves no half a module.
    if let Some((path, _)) = scaffold.iter().find(|(path, _)| root.join(path).exists()) {
        return Err(Failure::new(
            "MODULE_EXISTS",
            format!("{} already exists.", root.join(path).display()),
        ));
    }
    for (path, content) in scaffold {
        let target = root.join(&path);
        if let Some(parent) = target.parent() {
            fs::create_dir_all(parent).map_err(|error| Failure::io(parent, &error))?;
        }
        fs::write(&target, content).map_err(|error| Failure::io(&target, &error))?;
        written.push(path);
    }

    // Generation proves the new spec parses and writes the bindings.
    let display = format!("modules/{name}");
    let reports = workspace::run(&root, false)?;
    let report = reports
        .iter()
        .find(|report| report.module.display == display)
        .expect("the new module is discovered");
    if let Some(error) = report.errors.first() {
        return Err(Failure::new("SPEC_INVALID", error.to_string()));
    }
    written.extend(
        report
            .drift
            .iter()
            .map(|drift| format!("{display}/{}", drift.path())),
    );
    written.sort();

    let implementation = if kind == "rust" {
        format!("{display}/rust/src/lib.rs")
    } else {
        format!("{display}/ios/, {display}/android/, and {display}/web/")
    };
    let text = format!(
        "Created {display} ({} files).\n\nNext:\n  1. Write the trait in {display}/spec/src/lib.rs and run `bun run generate`.\n  2. Get the spec reviewed. Its status stays `spec` in {display}/crosstive-module.json.\n  3. Implement it in {implementation}, then set the status to `implemented`.\n",
        written.len()
    );
    let data = json!({
        "module": display,
        "kind": kind,
        "files": written,
    });
    Ok(Outcome::new(data, text))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_kebab_case_names_only() {
        for name in ["kv", "secure-store", "nfc2"] {
            assert!(is_module_name(name), "{name}");
        }
        for name in ["", "Kv", "secure_store", "-kv", "kv-", "a--b", "2fa"] {
            assert!(!is_module_name(name), "{name}");
        }
    }

    #[test]
    fn a_rust_module_ships_its_prebuilt_libraries() {
        let manifest: serde_json::Value =
            serde_json::from_str(&package_json("secure-store", "SecureStore", "rust")).unwrap();
        assert_eq!(manifest["name"], "@crosstive/secure-store");
        assert_eq!(manifest["files"][3], "rust/dist");
        assert_eq!(
            manifest["codegenConfig"]["ios"]["modulesProvider"]["CrosstiveSecureStore"],
            "CrosstiveSecureStoreProvider"
        );
    }
}
