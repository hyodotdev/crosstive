//! The app extensions that installed modules bring to an iOS app: a target for
//! each, and the app group and URL scheme it shares with the app.

use std::fs;

use crosstive_codegen::native::AppExtension;
use serde_json::{Value, json};

use crate::config::{Config, ShareType, file_name};
use crate::native::plist_document;
use crate::native::{append_after, insert_section, insert_sorted, object_id};
use crate::native_project::pbxproj_string;
use crate::output::Failure;
use crate::project::InstalledModule;
use crate::template::Rendered;
use crate::widgets;

/// The entitlement that lists app groups.
pub const APP_GROUPS: &str = "com.apple.security.application-groups";

/// What one module brings.
pub struct Extension<'a> {
    module: &'a InstalledModule,
    declared: &'a AppExtension,
    /// A source file that depends on the app, and its name.
    written: Option<(&'static str, String)>,
}

impl Extension<'_> {
    /// The names of its source files in the target.
    fn sources(&self) -> impl Iterator<Item = &str> {
        let declared = self.declared.sources.iter().map(|source| file_name(source));
        declared.chain(self.written.iter().map(|(name, _)| *name))
    }
}

/// The extension of each module that brings one to iOS.
pub fn all<'a>(
    config: &Config,
    modules: &'a [InstalledModule],
) -> impl Iterator<Item = Extension<'a>> {
    modules
        .iter()
        .filter(|module| module.ir.platforms.iter().any(|id| id == "ios"))
        // An app without widgets has nothing to put in their extension.
        .filter(|module| !widgets::draws(module) || !config.widgets.is_empty())
        .filter_map(|module| {
            Some(Extension {
                module,
                declared: module.declaration.ios.extension.as_ref()?,
                written: widgets::draws(module)
                    .then(|| (widgets::SWIFT_FILE, widgets::swift(config))),
            })
        })
}

pub fn app_group(config: &Config) -> String {
    format!("group.{}", config.ios_bundle_identifier())
}

/// The URL scheme an extension opens the app with.
pub fn app_scheme(config: &Config) -> String {
    format!("crosstive.{}", config.ios_bundle_identifier())
}

/// What the app and each extension have in `Info.plist` to find each other.
pub fn shared_info_plist(config: &Config) -> [(&'static str, Value); 2] {
    [
        ("CrosstiveAppGroup", json!(app_group(config))),
        ("CrosstiveAppScheme", json!(app_scheme(config))),
    ]
}

fn target(config: &Config, extension: &AppExtension) -> String {
    format!("{}{}", config.name, extension.name)
}

/// The files of the extension's target, under `ios/`.
pub fn files(config: &Config, extension: &Extension) -> Result<Vec<Rendered>, Failure> {
    let Extension {
        module,
        declared,
        written,
    } = extension;
    let target = target(config, declared);
    let file = |name: String, bytes: Vec<u8>| Rendered {
        path: format!("ios/{target}/{name}"),
        bytes,
        executable: false,
    };
    let mut files = Vec::new();
    for source in &declared.sources {
        let bytes = fs::read(module.directory.join(source)).map_err(|_| {
            Failure::new(
                "MODULE_INVALID",
                format!(
                    "{} names {source} in `ios.extension.sources`, which does not exist. Reinstall the package.",
                    module.package
                ),
            )
        })?;
        files.push(file(file_name(source).to_owned(), bytes));
    }
    if let Some((name, text)) = written {
        files.push(file((*name).to_owned(), text.clone().into_bytes()));
    }
    files.push(file("Info.plist".into(), info_plist(config, declared)));
    let groups = json!([app_group(config)]);
    files.push(file(
        format!("{target}.entitlements"),
        plist_document([(APP_GROUPS, &groups)]).into_bytes(),
    ));
    Ok(files)
}

fn info_plist(config: &Config, extension: &AppExtension) -> Vec<u8> {
    let mut entries = json!({
        "CFBundleDevelopmentRegion": "en",
        "CFBundleDisplayName": config.display_name(),
        "CFBundleExecutable": "$(EXECUTABLE_NAME)",
        "CFBundleIdentifier": "$(PRODUCT_BUNDLE_IDENTIFIER)",
        "CFBundleInfoDictionaryVersion": "6.0",
        "CFBundleName": "$(PRODUCT_NAME)",
        "CFBundlePackageType": "$(PRODUCT_BUNDLE_PACKAGE_TYPE)",
        "CFBundleShortVersionString": "$(MARKETING_VERSION)",
        "CFBundleVersion": "$(CURRENT_PROJECT_VERSION)",
        // `pod install` adds this to every `Info.plist` without it, and each build would then differ.
        "RCTNewArchEnabled": true,
    });
    for (key, value) in shared_info_plist(config) {
        entries[key] = value;
    }
    for (key, value) in &extension.info_plist {
        entries[key] = value.clone();
    }
    let point = &mut entries["NSExtension"];
    if point["NSExtensionPointIdentifier"] == "com.apple.share-services" {
        point["NSExtensionAttributes"] = json!({ "NSExtensionActivationRule": share_rule(config) });
    }
    let entries = entries.as_object().expect("an object");
    plist_document(entries.iter().map(|(key, value)| (key.as_str(), value))).into_bytes()
}

/// When the share sheet shows the app.
fn share_rule(config: &Config) -> Value {
    let most = config.share_receiver.max_files();
    let mut rule = json!({});
    for kind in config.share_receiver.types() {
        let (key, value) = match kind {
            ShareType::Image => (
                "NSExtensionActivationSupportsImageWithMaxCount",
                json!(most),
            ),
            ShareType::Video => (
                "NSExtensionActivationSupportsMovieWithMaxCount",
                json!(most),
            ),
            ShareType::File => ("NSExtensionActivationSupportsFileWithMaxCount", json!(most)),
            ShareType::Link => ("NSExtensionActivationSupportsWebURLWithMaxCount", json!(1)),
            ShareType::Text => ("NSExtensionActivationSupportsText", json!(true)),
        };
        rule[key] = value;
    }
    rule
}

/// `pbxproj` with the extension's target, which the app embeds.
pub fn add_target(pbxproj: &str, config: &Config, extension: &Extension) -> String {
    let app = &config.name;
    let declared = extension.declared;
    let target = target(config, declared);
    let id = |what: &str| object_id(&format!("extension {target} {what}"));
    let product = format!("{target}.appex");
    let mut text = pbxproj.to_owned();

    let mut build_files = String::new();
    let mut members = String::new();
    for name in extension.sources() {
        let (reference, build) = (id(name), id(&format!("build {name}")));
        text = insert_sorted(
            &text,
            "PBXBuildFile",
            &format!(
                "\t\t{build} /* {name} in Sources */ = {{isa = PBXBuildFile; fileRef = {reference} /* {name} */; }};\n"
            ),
        );
        text = file_reference(&text, &reference, name, "sourcecode.swift");
        build_files.push_str(&format!("\t\t\t\t{build} /* {name} in Sources */,\n"));
        members.push_str(&format!("\t\t\t\t{reference} /* {name} */,\n"));
    }
    for (name, kind) in [
        ("Info.plist".to_owned(), "text.plist.xml"),
        (format!("{target}.entitlements"), "text.plist.entitlements"),
    ] {
        text = file_reference(&text, &id(&name), &name, kind);
        members.push_str(&format!("\t\t\t\t{} /* {name} */,\n", id(&name)));
    }
    let embedded = id("embed");
    text = insert_sorted(
        &text,
        "PBXBuildFile",
        &format!(
            "\t\t{embedded} /* {product} in Embed Foundation Extensions */ = {{isa = PBXBuildFile; fileRef = {} /* {product} */; settings = {{ATTRIBUTES = (RemoveHeadersOnCopy, ); }}; }};\n",
            id("product")
        ),
    );
    text = insert_sorted(
        &text,
        "PBXFileReference",
        &format!(
            "\t\t{} /* {product} */ = {{isa = PBXFileReference; explicitFileType = \"wrapper.app-extension\"; includeInIndex = 0; path = {product}; sourceTree = BUILT_PRODUCTS_DIR; }};\n",
            id("product")
        ),
    );

    let project = "83CBB9F71A601CBA00E9B192 /* Project object */";
    text = insert_section(
        &text,
        "PBXContainerItemProxy",
        &format!(
            "\t\t{} /* PBXContainerItemProxy */ = {{\n\t\t\tisa = PBXContainerItemProxy;\n\t\t\tcontainerPortal = {project};\n\t\t\tproxyType = 1;\n\t\t\tremoteGlobalIDString = {};\n\t\t\tremoteInfo = {target};\n\t\t}};\n",
            id("proxy"),
            id("target")
        ),
    );
    text = insert_section(
        &text,
        "PBXTargetDependency",
        &format!(
            "\t\t{} /* PBXTargetDependency */ = {{\n\t\t\tisa = PBXTargetDependency;\n\t\t\ttarget = {} /* {target} */;\n\t\t\ttargetProxy = {} /* PBXContainerItemProxy */;\n\t\t}};\n",
            id("dependency"),
            id("target"),
            id("proxy")
        ),
    );
    text = insert_section(
        &text,
        "PBXGroup",
        &format!(
            "\t\t{} /* {target} */ = {{\n\t\t\tisa = PBXGroup;\n\t\t\tchildren = (\n{members}\t\t\t);\n\t\t\tpath = {target};\n\t\t\tsourceTree = \"<group>\";\n\t\t}};\n",
            id("group")
        ),
    );
    text = append_after(
        &text,
        &format!("\t\t\t\t13B07FAE1A68108700A75B9A /* {app} */,\n"),
        &format!("\t\t\t\t{} /* {target} */,\n", id("group")),
    );
    text = append_after(
        &text,
        &format!("\t\t\t\t13B07F961A680F5B00A75B9A /* {app}.app */,\n"),
        &format!("\t\t\t\t{} /* {product} */,\n", id("product")),
    );
    for (section, phase, files) in [
        ("PBXSourcesBuildPhase", "Sources", build_files.as_str()),
        ("PBXFrameworksBuildPhase", "Frameworks", ""),
        ("PBXResourcesBuildPhase", "Resources", ""),
    ] {
        text = insert_section(
            &text,
            section,
            &format!(
                "\t\t{} /* {phase} */ = {{\n\t\t\tisa = {section};\n\t\t\tbuildActionMask = 2147483647;\n\t\t\tfiles = (\n{files}\t\t\t);\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t}};\n",
                id(phase)
            ),
        );
    }
    text = embed(
        &text,
        &format!("\t\t\t\t{embedded} /* {product} in Embed Foundation Extensions */,\n"),
    );
    text = append_after(
        &text,
        "\t\t\tdependencies = (\n",
        &format!("\t\t\t\t{} /* PBXTargetDependency */,\n", id("dependency")),
    );
    text = append_after(
        &text,
        &format!("\t\t\ttargets = (\n\t\t\t\t13B07F861A680F5B00A75B9A /* {app} */,\n"),
        &format!("\t\t\t\t{} /* {target} */,\n", id("target")),
    );
    let list = format!(
        "{} /* Build configuration list for PBXNativeTarget \"{target}\" */",
        id("configurations")
    );
    text = insert_section(
        &text,
        "PBXNativeTarget",
        &format!(
            "\t\t{} /* {target} */ = {{\n\t\t\tisa = PBXNativeTarget;\n\t\t\tbuildConfigurationList = {list};\n\t\t\tbuildPhases = (\n\t\t\t\t{} /* Sources */,\n\t\t\t\t{} /* Frameworks */,\n\t\t\t\t{} /* Resources */,\n\t\t\t);\n\t\t\tbuildRules = (\n\t\t\t);\n\t\t\tdependencies = (\n\t\t\t);\n\t\t\tname = {target};\n\t\t\tproductName = {target};\n\t\t\tproductReference = {} /* {product} */;\n\t\t\tproductType = \"com.apple.product-type.app-extension\";\n\t\t}};\n",
            id("target"),
            id("Sources"),
            id("Frameworks"),
            id("Resources"),
            id("product")
        ),
    );
    let mut configurations = String::new();
    for name in ["Debug", "Release"] {
        text = insert_section(
            &text,
            "XCBuildConfiguration",
            &configuration(config, declared, &target, name, &id(name)),
        );
        configurations.push_str(&format!("\t\t\t\t{} /* {name} */,\n", id(name)));
    }
    insert_section(
        &text,
        "XCConfigurationList",
        &format!(
            "\t\t{list} = {{\n\t\t\tisa = XCConfigurationList;\n\t\t\tbuildConfigurations = (\n{configurations}\t\t\t);\n\t\t\tdefaultConfigurationIsVisible = 0;\n\t\t\tdefaultConfigurationName = Release;\n\t\t}};\n"
        ),
    )
}

fn file_reference(pbxproj: &str, id: &str, name: &str, kind: &str) -> String {
    insert_sorted(
        pbxproj,
        "PBXFileReference",
        &format!(
            "\t\t{id} /* {name} */ = {{isa = PBXFileReference; lastKnownFileType = {kind}; path = {}; sourceTree = \"<group>\"; }};\n",
            pbxproj_string(name)
        ),
    )
}

/// `pbxproj` with `line` in the phase that copies extensions into the app.
fn embed(pbxproj: &str, line: &str) -> String {
    const NAME: &str = "Embed Foundation Extensions";
    let phase = object_id(NAME);
    if pbxproj.contains(&phase) {
        let begin = format!("\t\t\tname = \"{NAME}\";\n");
        return pbxproj.replacen(
            &format!("\t\t\t);\n{begin}"),
            &format!("{line}\t\t\t);\n{begin}"),
            1,
        );
    }
    let text = insert_section(
        pbxproj,
        "PBXCopyFilesBuildPhase",
        &format!(
            "\t\t{phase} /* {NAME} */ = {{\n\t\t\tisa = PBXCopyFilesBuildPhase;\n\t\t\tbuildActionMask = 2147483647;\n\t\t\tdstPath = \"\";\n\t\t\tdstSubfolderSpec = 13;\n\t\t\tfiles = (\n{line}\t\t\t);\n\t\t\tname = \"{NAME}\";\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t}};\n"
        ),
    );
    // Before the script phases: after one that names no outputs, Xcode finds a cycle.
    append_after(
        &text,
        "\t\t\t\t13B07F8E1A680F5B00A75B9A /* Resources */,\n",
        &format!("\t\t\t\t{phase} /* {NAME} */,\n"),
    )
}

fn configuration(
    config: &Config,
    extension: &AppExtension,
    target: &str,
    name: &str,
    id: &str,
) -> String {
    let bundle = format!(
        "{}.{}",
        config.ios_bundle_identifier(),
        extension.name.to_ascii_lowercase()
    );
    let mut settings = vec![
        ("CLANG_ENABLE_MODULES", "YES".to_owned()),
        ("CODE_SIGN_ENTITLEMENTS", format!("{target}/{target}.entitlements")),
        ("CURRENT_PROJECT_VERSION", config.ios_build_number().to_owned()),
        ("GENERATE_INFOPLIST_FILE", "NO".to_owned()),
        ("INFOPLIST_FILE", format!("{target}/Info.plist")),
        ("IPHONEOS_DEPLOYMENT_TARGET", extension.deployment_target.clone().unwrap_or_else(|| "15.1".into())),
        ("LD_RUNPATH_SEARCH_PATHS", "(\n\t\t\t\t\t\"$(inherited)\",\n\t\t\t\t\t\"@executable_path/Frameworks\",\n\t\t\t\t\t\"@executable_path/../../Frameworks\",\n\t\t\t\t)".to_owned()),
        ("MARKETING_VERSION", config.version().to_owned()),
        ("PRODUCT_BUNDLE_IDENTIFIER", pbxproj_string(&bundle)),
        ("PRODUCT_NAME", "\"$(TARGET_NAME)\"".to_owned()),
        ("SKIP_INSTALL", "YES".to_owned()),
        ("SUPPORTED_PLATFORMS", "\"iphoneos iphonesimulator\"".to_owned()),
        ("SWIFT_VERSION", "6.0".to_owned()),
        ("TARGETED_DEVICE_FAMILY", "\"1,2\"".to_owned()),
        ("VERSIONING_SYSTEM", "\"apple-generic\"".to_owned()),
    ];
    if let Some(team) = &config.ios.team_id {
        settings.push(("DEVELOPMENT_TEAM", team.clone()));
    }
    if name == "Debug" {
        settings.push(("SWIFT_OPTIMIZATION_LEVEL", "\"-Onone\"".to_owned()));
    }
    settings.sort_unstable();
    let settings: String = settings
        .iter()
        .map(|(key, value)| format!("\t\t\t\t{key} = {value};\n"))
        .collect();
    format!(
        "\t\t{id} /* {name} */ = {{\n\t\t\tisa = XCBuildConfiguration;\n\t\t\tbuildSettings = {{\n{settings}\t\t\t}};\n\t\t\tname = {name};\n\t\t}};\n"
    )
}
