//! The native project of an app: renders the template and makes `ios/`,
//! `android/`, `web/`, and, for an app on react-native-tvos, `tvos/` match it.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io::ErrorKind;
use std::path::Path;

use crosstive_codegen::lang::kotlin;
use crosstive_codegen::{abi, manifest};
use serde_json::{Value, json};

use crate::app_intents;
use crate::cli::PLATFORMS;
use crate::config::{
    self, AdaptiveIcon, Config, Linkage, Orientation, PackageManager, PodfileValue, ShareType,
};
use crate::extension;
use crate::native::{self, Phase};
use crate::output::Failure;
use crate::project::{self, InstalledModule};
use crate::runtime_id;
use crate::template::{self, Rendered};
use crate::widgets;

/// In each native directory: the files a build wrote there. Its presence
/// marks the directory as managed.
pub const RECORD: &str = ".crosstive-native.json";

/// One file a build creates, updates, or removes.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Change {
    pub path: String,
    pub kind: &'static str,
}

/// `config` with the fonts that the app's packages bring. The app's own file of
/// the same name stands in for a package's.
fn with_package_fonts(root: &Path, config: &Config) -> Result<Config, Failure> {
    let mut config = config.clone();
    for font in project::package_fonts(root)? {
        let name = config::file_name(&font);
        if !config
            .fonts
            .iter()
            .any(|own| config::file_name(own) == name)
        {
            config.fonts.push(font);
        }
    }
    Ok(config)
}

/// Every file of the native project for `platform`, relative to the app.
pub fn render(
    root: &Path,
    config: &Config,
    modules: &[InstalledModule],
    platform: &str,
) -> Result<Vec<Rendered>, Failure> {
    let config = &with_package_fonts(root, config)?;
    // tvOS renders the iOS project, then retargets it.
    let (id, tvos, web) = (platform, platform == "tvos", platform == "web");
    let platform = if tvos { "ios" } else { platform };
    let ios = platform == "ios";
    if platform == "android" {
        check_android_values(config, modules)?;
    }
    let updates = match &config.updates {
        Some(settings) if !web => Some(updates(root, config, settings, modules, id)?),
        _ => None,
    };
    let owned = app_owned(root, platform)?;
    let has = |name: &str| owned.iter().any(|entry| entry == name);
    // The class whose hooks run: the app's, when it has one.
    let hooks = |own: bool| match own {
        true => "AppHooks".to_owned(),
        false => "CrosstiveAppHooks".to_owned(),
    };
    let tokens = [
        ("__NAME__", config.name.clone()),
        (
            "__DISPLAY_NAME_XML__",
            template::xml_text(config.display_name()),
        ),
        (
            "__DISPLAY_NAME_ANDROID__",
            android_string(config.display_name()),
        ),
        ("__VERSION__", config.version().to_owned()),
        (
            "__IOS_BUNDLE_ID_PBXPROJ__",
            pbxproj_string(&config.ios_bundle_identifier()),
        ),
        ("__IOS_BUILD_NUMBER__", config.ios_build_number().to_owned()),
        (
            "__IOS_ENTITLEMENTS_SETTING__",
            match ios && entitlements(config, modules, tvos)?.is_empty() {
                true => String::new(),
                false => format!(
                    "\t\t\t\tCODE_SIGN_ENTITLEMENTS = {};\n",
                    pbxproj_string(&format!("{0}/{0}.entitlements", config.name))
                ),
            },
        ),
        (
            "__IOS_TEAM_SETTING__",
            match &config.ios.team_id {
                Some(team) => format!("\t\t\t\tDEVELOPMENT_TEAM = {team};\n"),
                None => String::new(),
            },
        ),
        ("__IOS_APP_HOOKS__", hooks(has("AppHooks.swift"))),
        ("__IOS_PODFILE_SETTINGS__", podfile_settings(config)),
        (
            "__IOS_FRAMEWORKS__",
            match config.ios.use_frameworks {
                None => String::new(),
                Some(Linkage::Dynamic) => "\nuse_frameworks! :linkage => :dynamic\n".into(),
                Some(Linkage::Static) => "\nuse_frameworks! :linkage => :static\n".into(),
            },
        ),
        ("__IOS_ORIENTATIONS__", ios_orientations(config)),
        (
            "__INFO_PLIST_ENTRIES__",
            // Android does not wait for text only iOS shows.
            match ios {
                true => {
                    let updates = updates.as_ref();
                    let mut entries = info_plist(config, modules, tvos)?;
                    entries.extend(updates.map(|updates| ("CrosstiveUpdates", updates.clone())));
                    native::plist_entries(entries.iter().map(|(key, value)| (*key, value)), 1)
                }
                false => String::new(),
            },
        ),
        (
            "__ANDROID_PACKAGE_PATH__",
            config.android_package().replace('.', "/"),
        ),
        ("__ANDROID_PACKAGE__", config.android_package()),
        (
            "__ANDROID_PACKAGE_KOTLIN__",
            kotlin_package(&config.android_package()),
        ),
        (
            "__ANDROID_VERSION_CODE__",
            config.android_version_code().to_string(),
        ),
        (
            "__ANDROID_PERMISSIONS__",
            android_permissions(config, modules),
        ),
        (
            "__ANDROID_APPLICATION_ENTRIES__",
            config
                .android
                .meta_data
                .iter()
                .map(|(name, value)| (name.as_str(), value.clone()))
                .chain(android_launch_modules(modules))
                .chain(updates.iter().map(|value| (ANDROID_UPDATES, value.to_string())))
                .map(|(name, value)| {
                    format!(
                        "      <meta-data android:name=\"{name}\" android:value=\"{}\" />\n",
                        template::xml_text(&value).replace('"', "&quot;")
                    )
                })
                .collect(),
        ),
        (
            "__IOS_LAUNCH_DECLARATIONS__",
            launch_functions(modules, if tvos { "tvos" } else { "ios" })
                .map(|function| format!("void {function}(void);\n"))
                .collect(),
        ),
        (
            "__IOS_LAUNCH_MODULES__",
            launch_functions(modules, if tvos { "tvos" } else { "ios" })
                .map(|function| format!("    {function}()\n"))
                .collect(),
        ),
        (
            "__IOS_APP_INTENTS__",
            match tvos || app_intents::all(config, modules).is_empty() {
                true => String::new(),
                false => "    AppIntentsSetup.start()\n".into(),
            },
        ),
        ("__ANDROID_BUILD_IDS__", android_build_ids(modules)),
        (
            "__ANDROID_ACTIVITY_ATTRIBUTES__",
            android_activity_attributes(config),
        ),
        (
            "__ANDROID_LAUNCHER_FILTER__",
            match config.alternate_icons.is_empty() {
                true => LAUNCHER_FILTER.into(),
                false => String::new(),
            },
        ),
        (
            "__ANDROID_INTENT_FILTERS__",
            android_intent_filters(config, modules),
        ),
        ("__ANDROID_LAUNCHER_ALIASES__", launcher_aliases(config)),
        (
            "__ANDROID_WIDGETS__",
            widgets::android_receivers(config, modules),
        ),
        (
            "__IOS_ALTERNATE_ICONS__",
            match config.alternate_icons.is_empty() {
                true => String::new(),
                false => "\t\t\t\tASSETCATALOG_COMPILER_INCLUDE_ALL_APPICON_ASSETS = YES;\n".into(),
            },
        ),
        (
            "__ANDROID_GRADLE_CLASSPATHS__",
            config
                .android
                .gradle_plugins
                .iter()
                .map(|plugin| format!("        classpath(\"{}\")\n", plugin.classpath))
                .collect(),
        ),
        (
            "__ANDROID_GRADLE_PLUGINS__",
            config
                .android
                .gradle_plugins
                .iter()
                .map(|plugin| format!("apply plugin: \"{}\"\n", plugin.id))
                .collect(),
        ),
        (
            "__ANDROID_SPLASH_STYLE__",
            match &config.splash {
                None => String::new(),
                Some(splash) => format!(
                    "\n    <!-- The window background while the app starts. -->\n    <style name=\"SplashTheme\" parent=\"AppTheme\">\n        <item name=\"android:windowBackground\">{}</item>\n    </style>\n",
                    match splash.image {
                        Some(_) => "@drawable/splash_screen",
                        None => "@color/splash_background",
                    }
                ),
            },
        ),
        (
            "__ANDROID_SPLASH_THEME_END__",
            match config.splash {
                Some(_) => "    setTheme(R.style.AppTheme)\n".into(),
                None => String::new(),
            },
        ),
        (
            "__ANDROID_APP_HOOKS__",
            hooks(
                root.join("native/android/kotlin/AppHooks.kt").is_file(),
            ),
        ),
        (
            "__ANDROID_MAVEN_REPOSITORIES__",
            android_maven_repositories(config, modules),
        ),
        ("__ANDROID_MINIFY__", config.android.minify.to_string()),
        (
            "__ANDROID_VALUES__",
            config
                .android
                .values
                .iter()
                .map(|(name, value)| {
                    format!(
                        "        manifestPlaceholders[\"{name}\"] = \"{value}\"\n        resValue \"string\", \"{name}\", \"{value}\"\n"
                    )
                })
                .collect(),
        ),
        (
            "__ANDROID_SIGNING_CONFIG__",
            match &config.android.signing {
                None => String::new(),
                Some(signing) => replace(
                    template::source("parts/android/signing_config.gradle"),
                    &[
                        ("__STORE_FILE__", signing.store_file.clone()),
                        ("__STORE_PASSWORD__", signing.store_password.clone()),
                        ("__KEY_ALIAS__", signing.key_alias.clone()),
                        ("__KEY_PASSWORD__", signing.key_password.clone()),
                    ],
                ),
            },
        ),
        (
            "__ANDROID_RELEASE_SIGNING__",
            match &config.android.signing {
                None => "            // Stores refuse this key. `android.signing` in crosstive.json names yours.\n            signingConfig signingConfigs.debug\n".into(),
                Some(signing) => format!(
                    "            // Without the release key, sign with the debug key, which stores refuse.\n            signingConfig System.getenv(\"{}\") ? signingConfigs.release : signingConfigs.debug\n",
                    signing.store_file
                ),
            },
        ),
        (
            "__ANDROID_PROGUARD_RULES__",
            match has("proguard-rules.pro") {
                true => ", \"../../native/android/proguard-rules.pro\"".into(),
                false => String::new(),
            },
        ),
        (
            "__ANDROID_SETTINGS__",
            android_settings(config, has("kotlin")),
        ),
        (
            "__ANDROID_NATIVE_MERGES__",
            android_native_merges(has("AndroidManifest.xml"), has("res")),
        ),
        (
            "__WEB_ICON__",
            match config.icon {
                Some(_) => "    <link rel=\"icon\" href=\"/icon.png\" />\n".to_owned(),
                None => String::new(),
            },
        ),
        (
            "__WEB_FONT_FACES__",
            config
                .fonts
                .iter()
                .map(|font| {
                    let name = config::file_name(font);
                    let (family, _) = name.rsplit_once('.').expect("a checked font name");
                    format!(
                        "      @font-face {{\n        font-family: \"{family}\";\n        src: url(\"/fonts/{name}\");\n      }}\n"
                    )
                })
                .collect(),
        ),
        (
            "__WEB_APPLICATION__",
            format!(
                "{{ id: {}, version: {}, build: {} }}",
                json!(config.ios_bundle_identifier()),
                json!(config.version()),
                json!(config.ios_build_number())
            ),
        ),
        (
            "__WEB_MODULE_IMPORTS__",
            modules
                .iter()
                .map(|module| {
                    let glue = manifest::web_glue(&module.ir);
                    let glue = glue.trim_end_matches(".ts");
                    format!(
                        "import {} from \"{}/{glue}\";\n",
                        module.ir.name, module.package
                    )
                })
                .collect(),
        ),
        (
            "__WEB_MODULES__",
            modules
                .iter()
                .map(|module| module.ir.name.clone())
                .collect::<Vec<_>>()
                .join(", "),
        ),
        // A monorepo keeps these in the node_modules of a directory above the app.
        (REACT_NATIVE, from_xcode_project(root, REACT_NATIVE)),
        (RUNTIME, from_xcode_project(root, RUNTIME)),
    ];
    // Gradle asks Node.js for both, and only its comments name them.
    let tokens = &tokens[..tokens.len() - if ios { 0 } else { 2 }];
    let mut files = template::render("native", &format!("{platform}/"), tokens);
    if ios && !tvos && package_manager(root, config)? == PackageManager::Swiftpm {
        // The SwiftPM project is the CocoaPods one with these files in place of its own.
        for mut file in template::render("native", "ios-swiftpm/", tokens) {
            file.path = file.path.replacen("ios-swiftpm/", "ios/", 1);
            files.retain(|existing| existing.path != file.path);
            files.push(file);
        }
    }
    let extra = match platform {
        "ios" => ios_files(root, config, modules, &owned, tvos, &mut files)?,
        "android" => android_files(root, config, modules, &mut files)?,
        _ => web_files(root, config)?,
    };
    for file in extra {
        files.retain(|existing| existing.path != file.path);
        files.push(file);
    }
    let platform = if tvos {
        files = files.into_iter().map(apple_tv).collect();
        "tvos"
    } else {
        platform
    };
    files.sort_by(|a, b| a.path.cmp(&b.path));
    mark_xcode_project(&mut files);
    let listed: Vec<&str> = files
        .iter()
        .map(|file| {
            file.path
                .strip_prefix(platform)
                .and_then(|path| path.strip_prefix('/'))
                .expect("under the platform directory")
        })
        .collect();
    let mut record =
        serde_json::to_string_pretty(&json!({ "files": listed })).expect("the record serializes");
    record.push('\n');
    files.push(Rendered {
        path: format!("{platform}/{RECORD}"),
        bytes: record.into_bytes(),
        executable: false,
    });
    Ok(files)
}

/// Packages as the Xcode project names them.
const REACT_NATIVE: &str = "../node_modules/react-native";
const RUNTIME: &str = "../node_modules/crosstive";

/// `path`, one of the two above, with a `../` for each directory between the
/// app and the `node_modules` that holds the package.
fn from_xcode_project(root: &Path, path: &str) -> String {
    let package = path.trim_start_matches("../node_modules/");
    let above = project::directories_above(root, package).unwrap_or_default();
    format!("{}{path}", "../".repeat(above))
}

/// `pod install` adds packages, search paths, and privacy reasons to these, so
/// their bytes on disk say nothing about `crosstive.json`.
fn edited_by_pod_install(path: &str) -> bool {
    path.ends_with(XCODE_PROJECT) || path.ends_with("/PrivacyInfo.xcprivacy")
}

const XCODE_PROJECT: &str = ".xcodeproj/project.pbxproj";

/// The project attribute that names what `edited_by_pod_install` files were
/// rendered from. Xcode and CocoaPods keep it. It is in the project and not in
/// the record, which Git can bring without the project.
const MARK: &str = "CrosstiveProject = ";

fn mark_xcode_project(files: &mut [Rendered]) {
    let rendered: String = files
        .iter()
        .filter(|file| edited_by_pod_install(&file.path))
        .map(|file| String::from_utf8_lossy(&file.bytes))
        .collect();
    let id = native::object_id(&rendered);
    for file in files {
        if file.path.ends_with(XCODE_PROJECT) {
            let start = "\t\t\tattributes = {\n";
            let marked = format!("{start}\t\t\t\t{MARK}{id};\n");
            file.bytes = String::from_utf8_lossy(&file.bytes)
                .replacen(start, &marked, 1)
                .into_bytes();
        }
    }
}

/// The id `mark_xcode_project` put into `project`.
fn mark(project: &[u8]) -> Option<String> {
    let project = String::from_utf8_lossy(project);
    let (_, rest) = project.split_once(MARK)?;
    Some(rest.split_once(';')?.0.to_owned())
}

/// What builds the iOS app's native libraries. React Native publishes SwiftPM
/// frameworks; react-native-tvos does not, so an app on it uses CocoaPods.
pub fn package_manager(root: &Path, config: &Config) -> Result<PackageManager, Failure> {
    let tvos = project::uses_react_native_tvos(root);
    let chosen = match config.ios.package_manager {
        Some(PackageManager::Swiftpm) if tvos => {
            return Err(Failure::new(
                "CONFIG_INVALID",
                "`ios.packageManager` cannot be `swiftpm` on react-native-tvos, which has no SwiftPM build. Remove the key.",
            ));
        }
        Some(chosen) => chosen,
        None if tvos => PackageManager::Cocoapods,
        None => PackageManager::Swiftpm,
    };
    let podfile_key = [
        ("useFrameworks", config.ios.use_frameworks.is_some()),
        ("staticPods", !config.ios.static_pods.is_empty()),
        ("podfileVariables", !config.ios.podfile_variables.is_empty()),
    ]
    .into_iter()
    .find(|(_, set)| *set);
    match podfile_key {
        Some((key, _)) if chosen == PackageManager::Swiftpm => Err(Failure::new(
            "CONFIG_INVALID",
            format!(
                "`ios.{key}` is a Podfile setting, and this app builds with SwiftPM. Remove it, or set `ios.packageManager` to `cocoapods`."
            ),
        )),
        _ => Ok(chosen),
    }
}

/// Names in `native/<platform>/`, the folder the app owns. One that nothing
/// would read is an error, as an unknown key is.
fn app_owned(root: &Path, platform: &str) -> Result<Vec<String>, Failure> {
    const ANDROID: &[&str] = &["AndroidManifest.xml", "kotlin", "proguard-rules.pro", "res"];
    let Ok(entries) = fs::read_dir(root.join("native").join(platform)) else {
        return Ok(Vec::new());
    };
    let mut names: Vec<String> = entries
        .filter_map(|entry| Some(entry.ok()?.file_name().to_string_lossy().into_owned()))
        .filter(|name| !name.starts_with('.'))
        .collect();
    names.sort_unstable();
    let template = format!("native/{platform}/__NAME__/");
    for name in &names {
        let problem = match platform {
            "ios" if !name.ends_with(".swift") => "only `.swift` files are read there",
            "ios" if template::exists(&format!("{template}{name}")) => {
                "the app template has a file with that name"
            }
            "android" if !ANDROID.contains(&name.as_str()) => {
                "only `AndroidManifest.xml`, `kotlin/`, `proguard-rules.pro`, and `res/` are read there"
            }
            "web" => "nothing is read there",
            _ => continue,
        };
        return Err(Failure::new(
            "CONFIG_INVALID",
            format!("native/{platform}/{name} cannot be used: {problem}."),
        ));
    }
    Ok(names)
}

/// Podfile lines that come before React Native's: the globals podspecs read,
/// and the pods that stay static.
fn podfile_settings(config: &Config) -> String {
    let mut text: String = config
        .ios
        .podfile_variables
        .iter()
        .map(|(name, value)| match value {
            PodfileValue::Switch(value) => format!("${name} = {value}\n"),
            PodfileValue::Text(value) => format!("${name} = '{value}'\n"),
        })
        .collect();
    if !text.is_empty() {
        text.push('\n');
    }
    if !config.ios.static_pods.is_empty() {
        let pods: Vec<String> = config
            .ios
            .static_pods
            .iter()
            .map(|pod| format!("'{pod}'"))
            .collect();
        text.push_str(&replace(
            template::source("parts/ios/static_pods.rb"),
            &[("__STATIC_PODS__", pods.join(", "))],
        ));
    }
    text
}

/// The app's Maven repositories, then the ones its modules need.
fn android_maven_repositories(config: &Config, modules: &[InstalledModule]) -> String {
    let mut all: Vec<&String> = Vec::new();
    let needed = modules
        .iter()
        .flat_map(|module| &module.declaration.android.maven_repositories);
    for repository in config.android.maven_repositories.iter().chain(needed) {
        if !all.contains(&repository) {
            all.push(repository);
        }
    }
    if all.is_empty() {
        return String::new();
    }
    let repositories: String = all
        .into_iter()
        .map(|repository| {
            let place = match repository.contains("://") {
                true => repository.clone(),
                false => format!("$rootDir/../{repository}"),
            };
            format!("        maven {{ url = uri(\"{place}\") }}\n")
        })
        .collect();
    format!("\nallprojects {{\n    repositories {{\n{repositories}    }}\n}}\n")
}

/// Name of the `<meta-data>` that lists the bridges of the modules the Android
/// runtime creates when the app starts. `Crosstive.kt` reads the same name.
const ANDROID_LAUNCH_MODULES: &str = "io.github.hyodotdev.crosstive.startsAtLaunch";

/// Name of the `<meta-data>` with what the Updates module needs, as JSON.
/// `UpdateStore.kt` reads the same name.
const ANDROID_UPDATES: &str = "io.github.hyodotdev.crosstive.updates";

/// What the Updates module reads in the app: `updates` of `crosstive.json`,
/// and the native code this project has.
fn updates(
    root: &Path,
    config: &Config,
    settings: &config::Updates,
    modules: &[InstalledModule],
    platform: &str,
) -> Result<Value, Failure> {
    if !modules.iter().any(|module| module.ir.name == "Updates") {
        return Err(Failure::new(
            "CONFIG_INVALID",
            "`updates` needs `@crosstive/updates`. Run `npx crosstive add updates` and install it, or remove the key.",
        ));
    }
    let runtime = runtime_id::of(root, config, modules, platform)?;
    Ok(settings.for_app(&runtime.id))
}

/// The installed modules that start with the app on `platform`.
fn launched<'a>(
    modules: &'a [InstalledModule],
    platform: &'a str,
) -> impl Iterator<Item = &'a InstalledModule> {
    modules.iter().filter(move |module| {
        module.declaration.starts_at_launch && module.ir.platforms.iter().any(|id| id == platform)
    })
}

/// The `<meta-data>` that names the modules Android starts with the app.
fn android_launch_modules(modules: &[InstalledModule]) -> Option<(&'static str, String)> {
    let bridges: Vec<String> = launched(modules, "android")
        .map(|module| kotlin::bridge_class(&module.ir))
        .collect();
    (!bridges.is_empty()).then(|| (ANDROID_LAUNCH_MODULES, bridges.join(",")))
}

/// The C function that creates each module `platform` starts with the app.
fn launch_functions<'a>(
    modules: &'a [InstalledModule],
    platform: &'a str,
) -> impl Iterator<Item = String> + 'a {
    launched(modules, platform).map(|module| format!("{}_launch", abi::prefix(&module.ir)))
}

/// The Gradle task that fills the string resources modules name in
/// `android.buildIds`, at the end of `app/build.gradle`.
fn android_build_ids(modules: &[InstalledModule]) -> String {
    let names: BTreeSet<&String> = modules
        .iter()
        .flat_map(|module| &module.declaration.android.build_ids)
        .collect();
    if names.is_empty() {
        return String::new();
    }
    let names: Vec<String> = names.iter().map(|name| format!("\"{name}\"")).collect();
    replace(
        template::source("parts/android/build_ids.gradle"),
        &[("__BUILD_IDS__", names.join(", "))],
    )
}

/// Settings at the end of the `android` block of `app/build.gradle`.
fn android_settings(config: &Config, kotlin: bool) -> String {
    let mut text = String::new();
    if !config.android.values.is_empty() {
        text.push_str("    buildFeatures {\n        resValues true\n    }\n");
    }
    if kotlin {
        text.push_str(
            "    sourceSets {\n        main.java.srcDir \"../../native/android/kotlin\"\n    }\n",
        );
    }
    text
}

/// Merges the app's own manifest and resources over the template's.
fn android_native_merges(manifest: bool, resources: bool) -> String {
    let mut merges = String::new();
    if manifest {
        merges.push_str("        variant.sources.manifests.addStaticManifestFile(\"../../native/android/AndroidManifest.xml\")\n");
    }
    if resources {
        merges.push_str(
            "        variant.sources.res.addStaticSourceDirectory(\"../../native/android/res\")\n",
        );
    }
    match merges.is_empty() {
        true => String::new(),
        false => format!(
            "\nandroidComponents {{\n    onVariants(selector().all()) {{ variant ->\n{merges}    }}\n}}\n"
        ),
    }
}

/// The translated texts of each language in `locales`.
fn locales<'a>(
    root: &Path,
    config: &'a Config,
) -> Result<BTreeMap<&'a str, BTreeMap<String, String>>, Failure> {
    config
        .locales
        .iter()
        .map(|(language, path)| {
            let invalid = |problem: &str| {
                Failure::new(
                    "CONFIG_INVALID",
                    format!("`locales.{language}` names {path}, which {problem}."),
                )
            };
            let text =
                fs::read_to_string(root.join(path)).map_err(|_| invalid("does not exist"))?;
            let texts = serde_json::from_str(&text)
                .map_err(|_| invalid("is not a JSON object of texts"))?;
            Ok((language.as_str(), texts))
        })
        .collect()
}

/// The text of a file the template rendered, to be changed in place.
fn change(files: &mut [Rendered], path: &str, change: impl FnOnce(String) -> String) {
    let file = files
        .iter_mut()
        .find(|file| file.path == path)
        .expect("the template has the file");
    let text = String::from_utf8(std::mem::take(&mut file.bytes)).expect("a text file");
    file.bytes = change(text).into_bytes();
}

/// `text` as the value of an Android string resource, which also reads `'`
/// and `"`, and a leading `?` or `@`, as syntax.
pub fn android_string(text: &str) -> String {
    let escaped = template::xml_text(text)
        .replace('\\', "\\\\")
        .replace('\'', "\\'")
        .replace('"', "\\\"");
    if escaped.starts_with(['?', '@']) {
        format!("\\{escaped}")
    } else {
        escaped
    }
}

/// `package` as Kotlin declares it: `in.shop.app` becomes `` `in`.shop.app ``.
pub fn kotlin_package(package: &str) -> String {
    const KEYWORDS: &[&str] = &[
        "as",
        "fun",
        "in",
        "is",
        "object",
        "typealias",
        "typeof",
        "val",
        "var",
        "when",
    ];
    package
        .split('.')
        .map(|part| match KEYWORDS.contains(&part) {
            true => format!("`{part}`"),
            false => part.to_owned(),
        })
        .collect::<Vec<_>>()
        .join(".")
}

/// What changes when an iOS project file is built for Apple TV instead, as
/// react-native-tvos's TV template does it.
const APPLE_TV: &[(&str, &str)] = &[
    ("platform :ios,", "platform :tvos,"),
    ("IPHONEOS_DEPLOYMENT_TARGET", "TVOS_DEPLOYMENT_TARGET"),
    ("SDKROOT = iphoneos;", "SDKROOT = appletvos;"),
    (
        "SUPPORTED_PLATFORMS = \"iphoneos iphonesimulator\";",
        "SUPPORTED_PLATFORMS = \"appletvos appletvsimulator\";",
    ),
    (
        "TARGETED_DEVICE_FAMILY = \"1,2\";",
        "TARGETED_DEVICE_FAMILY = 3;",
    ),
    ("[sdk=iphoneos*]", "[sdk=appletvos*]"),
    ("[sdk=iphonesimulator*]", "[sdk=appletvsimulator*]"),
    (
        "com.apple.InterfaceBuilder3.CocoaTouch.Storyboard.XIB",
        "com.apple.InterfaceBuilder.AppleTV.Storyboard",
    ),
    (
        "targetRuntime=\"iOS.CocoaTouch\"",
        "targetRuntime=\"AppleTV\"",
    ),
    (
        "<device id=\"retina4_7\" orientation=\"portrait\" appearance=\"light\"/>",
        "<device id=\"appleTV\" appearance=\"light\"/>",
    ),
    (
        "<deployment identifier=\"iOS\"/>",
        "<deployment identifier=\"tvOS\"/>",
    ),
];

/// An iOS project file moved to `tvos/` and retargeted at Apple TV.
fn apple_tv(file: Rendered) -> Rendered {
    let path = format!(
        "tvos/{}",
        file.path.strip_prefix("ios/").expect("an iOS file")
    );
    let bytes = match String::from_utf8(file.bytes) {
        Ok(text) => APPLE_TV
            .iter()
            .fold(text, |text, (ios, tv)| text.replace(ios, tv))
            .into_bytes(),
        Err(error) => error.into_bytes(),
    };
    Rendered {
        path,
        bytes,
        ..file
    }
}

fn file(path: String, bytes: impl Into<Vec<u8>>) -> Rendered {
    Rendered {
        path,
        bytes: bytes.into(),
        executable: false,
    }
}

/// Copies of the files a config names, under `directory`.
fn copied(root: &Path, directory: &str, paths: &[String]) -> Result<Vec<Rendered>, Failure> {
    paths
        .iter()
        .map(|path| {
            let bytes = fs::read(root.join(path)).map_err(|_| {
                Failure::new(
                    "CONFIG_INVALID",
                    format!("crosstive.json names {path}, which does not exist."),
                )
            })?;
            Ok(file(
                format!("{directory}/{}", config::file_name(path)),
                bytes,
            ))
        })
        .collect()
}

/// `ios.icon` in the project. Xcode draws it instead of the catalog's icon of the same name.
const COMPOSED_ICON: &str = "AppIcon.icon";

/// iOS files a setting adds or replaces. Bundled files also change the Xcode
/// project already in `files`.
fn ios_files(
    root: &Path,
    config: &Config,
    modules: &[InstalledModule],
    sources: &[String],
    tvos: bool,
    files: &mut [Rendered],
) -> Result<Vec<Rendered>, Failure> {
    let app = format!("ios/{}", config.name);
    let mut extra = Vec::new();
    // Apple TV takes no Icon Composer file.
    let composed = config.ios.icon.as_ref().filter(|_| !tvos);
    let usual = config.icon.iter().filter(|_| composed.is_none());
    let usual = usual.map(|path| ("icon", "AppIcon", path));
    let alternates = config
        .alternate_icons
        .iter()
        .map(|(name, alternate)| ("alternateIcons", name.as_str(), &alternate.icon));
    for (field, name, path) in usual.chain(alternates) {
        let icon = native::load_png(root, field, path)?;
        native::require_square(&icon, field, 1024)?;
        let catalog = format!("{app}/Images.xcassets/{name}.appiconset");
        extra.push(file(
            format!("{catalog}/{name}.png"),
            native::png(&native::opaque(&icon, [255, 255, 255]), 1024, 1024),
        ));
        extra.push(file(
            format!("{catalog}/Contents.json"),
            format!("{{\n  \"images\" : [\n    {{\n      \"filename\" : \"{name}.png\",\n      \"idiom\" : \"universal\",\n      \"platform\" : \"ios\",\n      \"size\" : \"1024x1024\"\n    }}\n  ],\n  \"info\" : {{\n    \"author\" : \"xcode\",\n    \"version\" : 1\n  }}\n}}\n"),
        ));
    }
    if let Some(path) = composed {
        extra.extend(
            native::icon_composer_file(root, path)?
                .into_iter()
                .map(|(name, bytes)| file(format!("{app}/{COMPOSED_ICON}/{name}"), bytes)),
        );
    }
    if let Some(splash) = &config.splash {
        let [red, green, blue] = native::ib_channels(&splash.background_color);
        let color = format!(
            "red=\"{red}\" green=\"{green}\" blue=\"{blue}\" alpha=\"1\" colorSpace=\"custom\" customColorSpace=\"sRGB\""
        );
        let mut background = color.clone();
        let mut subviews = String::new();
        let mut constraints = String::new();
        let mut resources = String::new();
        if let Some(path) = &splash.image {
            let image = native::load_png(root, "splash.image", path)?;
            let (width, height) = splash_size(&image, splash.image_width);
            let set = format!("{app}/Images.xcassets/SplashImage.imageset");
            for scale in 1..=3 {
                let suffix = if scale == 1 {
                    String::new()
                } else {
                    format!("@{scale}x")
                };
                extra.push(file(
                    format!("{set}/SplashImage{suffix}.png"),
                    native::png(&image, width * scale, height * scale),
                ));
            }
            extra.push(file(
                format!("{set}/Contents.json"),
                "{\n  \"images\" : [\n    {\n      \"filename\" : \"SplashImage.png\",\n      \"idiom\" : \"universal\",\n      \"scale\" : \"1x\"\n    },\n    {\n      \"filename\" : \"SplashImage@2x.png\",\n      \"idiom\" : \"universal\",\n      \"scale\" : \"2x\"\n    },\n    {\n      \"filename\" : \"SplashImage@3x.png\",\n      \"idiom\" : \"universal\",\n      \"scale\" : \"3x\"\n    }\n  ],\n  \"info\" : {\n    \"author\" : \"xcode\",\n    \"version\" : 1\n  }\n}\n",
            ));
            let size = [
                ("__SPLASH_WIDTH__", width.to_string()),
                ("__SPLASH_HEIGHT__", height.to_string()),
                // Centered in the 375×667 canvas the storyboard is drawn on.
                (
                    "__SPLASH_X__",
                    ((375.0 - f64::from(width)) / 2.0).to_string(),
                ),
                (
                    "__SPLASH_Y__",
                    ((667.0 - f64::from(height)) / 2.0).to_string(),
                ),
            ];
            let part = |name: &str| replace(template::source(name), &size);
            subviews = part("parts/ios/LaunchScreenImage.xml");
            constraints = part("parts/ios/LaunchScreenImageConstraints.xml");
            resources = part("parts/ios/LaunchScreenImageResources.xml");
        }
        if let Some(dark) = &splash.dark {
            background = "name=\"SplashBackground\"".into();
            resources.push_str(&format!(
                "        <namedColor name=\"SplashBackground\">\n            <color {color}/>\n        </namedColor>\n"
            ));
            extra.push(file(
                format!("{app}/Images.xcassets/SplashBackground.colorset/Contents.json"),
                native::color_set(&splash.background_color, &dark.background_color),
            ));
        }
        if !resources.is_empty() {
            resources = format!("    <resources>\n{resources}    </resources>\n");
        }
        extra.push(file(
            format!("{app}/LaunchScreen.storyboard"),
            replace(
                template::source("parts/ios/LaunchScreen.storyboard"),
                &[
                    ("__SPLASH_COLOR__", background),
                    ("__SPLASH_SUBVIEWS__", subviews),
                    ("__SPLASH_CONSTRAINTS__", constraints),
                    ("__SPLASH_RESOURCES__", resources),
                ],
            ),
        ));
    }
    let entitlements = entitlements(config, modules, tvos)?;
    if !entitlements.is_empty() {
        extra.push(file(
            format!("{app}/{}.entitlements", config.name),
            native::plist_document(entitlements.iter().map(|(key, value)| (*key, value))),
        ));
    }
    let template = template::source("native/ios/__NAME__/Info.plist");
    let entries = info_plist(config, modules, tvos)?;
    let mut plist = String::new();
    change(files, &format!("{app}/Info.plist"), |text| {
        plist = entries
            .keys()
            .filter_map(|key| native::plist_block(template, key))
            .fold(text, |text, replaced| text.replacen(replaced, "", 1));
        plist.clone()
    });

    let mut languages = locales(root, config)?;
    if !languages.is_empty() {
        // Without its own entry, iOS would not offer the language Info.plist is in.
        let own = config.ios.info_plist.get("CFBundleDevelopmentRegion");
        let own = own.and_then(Value::as_str).unwrap_or("en");
        languages.entry(own).or_default();
    }
    for (language, texts) in &languages {
        for key in texts.keys() {
            if native::plist_block(&plist, key).is_none() {
                return Err(Failure::new(
                    "CONFIG_INVALID",
                    format!(
                        "`locales.{language}` translates `{key}`, which Info.plist does not have."
                    ),
                ));
            }
        }
        extra.push(file(
            format!("{app}/{language}.lproj/InfoPlist.strings"),
            native::strings_file(texts),
        ));
    }

    extra.extend(copied(root, &app, &config.fonts)?);
    extra.extend(copied(root, &app, &config.ios.files)?);
    let bundled: Vec<String> = config
        .fonts
        .iter()
        .chain(&config.ios.files)
        .map(|path| format!("{}/{}", config.name, config::file_name(path)))
        // The project already bundles a template file this one replaces.
        .filter(|path| !files.iter().any(|file| file.path == format!("ios/{path}")))
        .collect();
    let intents = app_intents::all(config, modules);
    let intents_file = format!("{}/{}", config.name, app_intents::SWIFT_FILE);
    let has_intents = !tvos && !intents.is_empty();
    if has_intents {
        extra.push(file(
            format!("ios/{intents_file}"),
            app_intents::swift(intents),
        ));
    }
    let extensions: Vec<_> = extension::all(config, modules).filter(|_| !tvos).collect();
    for extension in &extensions {
        extra.extend(extension::files(config, extension)?);
    }
    let project = format!("ios/{0}.xcodeproj/project.pbxproj", config.name);
    change(files, &project, |mut text| {
        for path in &bundled {
            text = native::xcode_file(&text, Phase::Resources, path);
        }
        if composed.is_some() {
            let path = format!("{}/{COMPOSED_ICON}", config.name);
            text = native::xcode_file(&text, Phase::Resources, &path);
        }
        for name in sources {
            text = native::xcode_file(&text, Phase::Sources, &format!("../native/ios/{name}"));
        }
        if has_intents {
            text = native::xcode_file(&text, Phase::Sources, &intents_file);
        }
        if !languages.is_empty() {
            let languages: Vec<&str> = languages.keys().copied().collect();
            text = native::xcode_locales(&text, &config.name, &languages);
        }
        for extension in &extensions {
            text = extension::add_target(&text, config, extension);
        }
        text
    });
    Ok(extra)
}

/// The fonts, and the icon of the browser's tab.
fn web_files(root: &Path, config: &Config) -> Result<Vec<Rendered>, Failure> {
    let mut files = copied(root, "web/fonts", &config.fonts)?;
    if let Some(path) = &config.icon {
        let icon = native::load_png(root, "icon", path)?;
        native::require_square(&icon, "icon", 1024)?;
        files.push(file("web/icon.png".into(), native::png(&icon, 192, 192)));
    }
    Ok(files)
}

/// Each density's scale in halves: hdpi is 1.5×.
const DENSITIES: [(&str, u32); 5] = [
    ("mdpi", 2),
    ("hdpi", 3),
    ("xhdpi", 4),
    ("xxhdpi", 6),
    ("xxxhdpi", 8),
];

/// The size of `dp` in pixels, at a scale of [`DENSITIES`].
fn pixels(dp: u32, halves: u32) -> u32 {
    dp * halves / 2
}

/// The launcher icon `name` at every density, and its round form.
fn launcher_icon(
    root: &Path,
    name: &str,
    field: &str,
    path: &str,
) -> Result<Vec<Rendered>, Failure> {
    let icon = native::load_png(root, field, path)?;
    native::require_square(&icon, field, 1024)?;
    let round = native::circle(&icon);
    let mut files = Vec::new();
    for (density, scale) in DENSITIES {
        let size = pixels(48, scale);
        for (name, image) in [(name, &icon), (&format!("{name}_round"), &round)] {
            files.push(file(
                format!("android/app/src/main/res/mipmap-{density}/{name}.png"),
                native::png(image, size, size),
            ));
        }
    }
    Ok(files)
}

/// The launcher icon `name` as Android 8 and later draw it.
fn adaptive_launcher_icon(
    root: &Path,
    name: &str,
    field: &str,
    adaptive: &AdaptiveIcon,
) -> Result<Vec<Rendered>, Failure> {
    let res = "android/app/src/main/res";
    let color = adaptive.background_color.as_deref();
    let mut files = Vec::new();
    for (key, path) in adaptive.images() {
        let field = format!("{field}.{key}");
        let mut image = native::load_png(root, &field, path)?;
        native::require_square(&image, &field, 432)?;
        let layer = match key {
            "backgroundImage" => {
                image = native::opaque(&image, color.map_or([255; 3], native::rgb));
                "background"
            }
            "monochromeImage" => {
                native::require_transparency(&image, &field)?;
                "monochrome"
            }
            _ => "foreground",
        };
        for (density, scale) in DENSITIES {
            let size = pixels(108, scale);
            files.push(file(
                format!("{res}/mipmap-{density}/{name}_{layer}.png"),
                native::png(&image, size, size),
            ));
        }
    }
    let monochrome = match adaptive.monochrome_image {
        Some(_) => "    <monochrome android:drawable=\"@mipmap/ic_launcher_monochrome\" />\n",
        None => "",
    };
    let background = match adaptive.background_image {
        Some(_) => "mipmap",
        None => "color",
    };
    let xml = template::source("parts/android/ic_launcher.xml")
        .replace("__MONOCHROME__", monochrome)
        .replace("__BACKGROUND__", background)
        .replace("ic_launcher", name);
    for name in [name, &format!("{name}_round")] {
        files.push(file(
            format!("{res}/mipmap-anydpi-v26/{name}.xml"),
            xml.clone(),
        ));
    }
    if let (Some(color), None) = (color, &adaptive.background_image) {
        files.push(file(
            format!("{res}/values/{name}_background.xml"),
            format!(
                "<resources>\n    <color name=\"{name}_background\">{color}</color>\n</resources>\n"
            ),
        ));
    }
    Ok(files)
}

/// Android files a setting adds or replaces.
fn android_files(
    root: &Path,
    config: &Config,
    modules: &[InstalledModule],
    files: &mut [Rendered],
) -> Result<Vec<Rendered>, Failure> {
    let res = "android/app/src/main/res";
    let mut extra = Vec::new();
    if let Some(path) = &config.icon {
        extra.extend(launcher_icon(root, "ic_launcher", "icon", path)?);
    }
    if let Some(adaptive) = &config.android.adaptive_icon {
        let field = "android.adaptiveIcon";
        extra.extend(adaptive_launcher_icon(
            root,
            "ic_launcher",
            field,
            adaptive,
        )?);
    }
    for (name, alternate) in &config.alternate_icons {
        let icon = format!("app_icon_{name}");
        extra.extend(launcher_icon(
            root,
            &icon,
            "alternateIcons",
            &alternate.icon,
        )?);
        if let Some(adaptive) = &alternate.adaptive_icon {
            let field = format!("alternateIcons.{name}.adaptiveIcon");
            extra.extend(adaptive_launcher_icon(root, &icon, &field, adaptive)?);
        }
    }
    if let Some(splash) = &config.splash {
        extra.push(file(
            format!("{res}/values/splash.xml"),
            format!(
                "<resources>\n    <color name=\"splash_background\">{}</color>\n</resources>\n",
                splash.background_color
            ),
        ));
        if let Some(dark) = &splash.dark {
            extra.push(file(
                format!("{res}/values-night/splash.xml"),
                format!(
                    "<resources>\n    <color name=\"splash_background\">{}</color>\n</resources>\n",
                    dark.background_color
                ),
            ));
        }
        let mut icon_item = String::new();
        if let Some(path) = &splash.image {
            let image = native::load_png(root, "splash.image", path)?;
            let (width, height) = splash_size(&image, splash.image_width);
            extra.push(file(
                format!("{res}/drawable-xxxhdpi/splash_image.png"),
                native::png(&image, width * 4, height * 4),
            ));
            extra.push(file(
                format!("{res}/drawable/splash_screen.xml"),
                replace(
                    template::source("parts/android/splash_screen.xml"),
                    &[
                        ("__SPLASH_WIDTH__", width.to_string()),
                        ("__SPLASH_HEIGHT__", height.to_string()),
                    ],
                ),
            ));
            icon_item = "        <item name=\"android:windowSplashScreenAnimatedIcon\">@drawable/splash_image</item>\n".into();
        }
        extra.push(file(
            format!("{res}/values-v31/styles.xml"),
            replace(
                template::source("parts/android/styles-v31.xml"),
                &[("__SPLASH_ICON_ITEM__", icon_item)],
            ),
        ));
    }
    for (language, texts) in locales(root, config)? {
        if let Some(name) = texts.get("CFBundleDisplayName") {
            extra.push(file(
                format!("{res}/values-b+{}/strings.xml", language.replace('-', "+")),
                format!(
                    "<resources>\n    <string name=\"app_name\">{}</string>\n</resources>\n",
                    android_string(name)
                ),
            ));
        }
    }
    if !config.android.gradle_properties.is_empty() {
        change(files, "android/gradle.properties", |text| {
            gradle_properties(&text, &config.android.gradle_properties)
        });
    }
    extra.extend(copied(
        root,
        "android/app/src/main/assets/fonts",
        &config.fonts,
    )?);
    extra.extend(copied(root, "android/app", &config.android.files)?);
    extra.extend(widgets::android_files(config, modules));
    Ok(extra)
}

/// `text` with each of `properties` in place of its own line, or added at the
/// end.
fn gradle_properties(text: &str, properties: &BTreeMap<String, String>) -> String {
    let mut lines: Vec<String> = text.lines().map(str::to_owned).collect();
    for (name, value) in properties {
        let line = format!("{name}={}", value.replace('\\', "\\\\"));
        match lines
            .iter_mut()
            .find(|own| own.split_once('=').is_some_and(|(key, _)| key == name))
        {
            Some(own) => *own = line,
            None => lines.push(line),
        }
    }
    lines.join("\n") + "\n"
}

/// The splash image's size in points or dp: `imageWidth` wide (200 when
/// unset), with the image's aspect ratio.
fn splash_size(image: &image::RgbaImage, width: Option<u32>) -> (u32, u32) {
    let width = width.unwrap_or(200);
    let (pixels_wide, pixels_high) = image.dimensions();
    let height = (u64::from(width) * u64::from(pixels_high) / u64::from(pixels_wide.max(1))).max(1);
    (width, u32::try_from(height).unwrap_or(u32::MAX))
}

fn replace(text: &str, tokens: &[(&str, String)]) -> String {
    tokens.iter().fold(text.to_owned(), |text, (token, value)| {
        text.replace(token, value)
    })
}

/// `<string>` lines of `UISupportedInterfaceOrientations` on iPhone.
fn ios_orientations(config: &Config) -> String {
    let names: &[&str] = match config.orientation {
        None | Some(Orientation::Portrait) => &["Portrait"],
        Some(Orientation::Landscape) => &["LandscapeLeft", "LandscapeRight"],
        Some(Orientation::Default) => &["Portrait", "LandscapeLeft", "LandscapeRight"],
    };
    names
        .iter()
        .map(|name| format!("\t\t<string>UIInterfaceOrientation{name}</string>\n"))
        .collect()
}

/// Attributes added to the `<activity>` element.
fn android_activity_attributes(config: &Config) -> String {
    let mut attributes = String::new();
    match config.orientation {
        Some(Orientation::Portrait) => {
            attributes.push_str("\n        android:screenOrientation=\"portrait\"")
        }
        Some(Orientation::Landscape) => {
            attributes.push_str("\n        android:screenOrientation=\"sensorLandscape\"");
        }
        None | Some(Orientation::Default) => {}
    }
    if config.splash.is_some() {
        attributes.push_str("\n        android:theme=\"@style/SplashTheme\"");
    }
    attributes
}

/// An intent filter that opens the app for each URL scheme.
const LAUNCHER_FILTER: &str = "        <intent-filter>\n            <action android:name=\"android.intent.action.MAIN\" />\n            <category android:name=\"android.intent.category.LAUNCHER\" />\n        </intent-filter>\n";

/// The launcher's entries of an app with `alternateIcons`: the usual icon, which is on, and one
/// for each other icon. The AppIcon module finds them by their names and turns them on and off.
fn launcher_aliases(config: &Config) -> String {
    if config.alternate_icons.is_empty() {
        return String::new();
    }
    let alternates = config
        .alternate_icons
        .keys()
        .map(|name| (name.as_str(), format!("app_icon_{name}")));
    std::iter::once(("", "ic_launcher".to_owned()))
        .chain(alternates)
        .map(|(name, icon)| {
            format!(
                "      <activity-alias\n        android:name=\".AppIcon_{name}\"\n        android:targetActivity=\".MainActivity\"\n        android:label=\"@string/app_name\"\n        android:icon=\"@mipmap/{icon}\"\n        android:roundIcon=\"@mipmap/{icon}_round\"\n        android:enabled=\"{}\"\n        android:exported=\"true\">\n{LAUNCHER_FILTER}      </activity-alias>\n",
                name.is_empty()
            )
        })
        .collect()
}

fn android_intent_filters(config: &Config, modules: &[InstalledModule]) -> String {
    let links: String = config
        .scheme
        .iter()
        .map(|scheme| {
            format!(
                "        <intent-filter>\n            <action android:name=\"android.intent.action.VIEW\" />\n            <category android:name=\"android.intent.category.DEFAULT\" />\n            <category android:name=\"android.intent.category.BROWSABLE\" />\n            <data android:scheme=\"{scheme}\" />\n        </intent-filter>\n"
            )
        })
        .collect();
    let receives = modules
        .iter()
        .any(|module| module.package == SHARE_RECEIVER);
    match receives {
        true => links + &share_filter(config),
        false => links,
    }
}

/// The module whose apps are in the share sheet.
const SHARE_RECEIVER: &str = "@crosstive/share-receiver";

/// The intent filter that puts the app in the share sheet.
fn share_filter(config: &Config) -> String {
    let mut actions = vec!["SEND"];
    if config.share_receiver.max_files() > 1 {
        actions.push("SEND_MULTIPLE");
    }
    let actions: String = actions
        .iter()
        .map(|action| {
            format!("            <action android:name=\"android.intent.action.{action}\" />\n")
        })
        .collect();
    let types: BTreeSet<&str> = config
        .share_receiver
        .types()
        .iter()
        .map(|kind| match kind {
            ShareType::Image => "image/*",
            ShareType::Video => "video/*",
            ShareType::Link | ShareType::Text => "text/plain",
            ShareType::File => "*/*",
        })
        .collect();
    let types: String = types
        .iter()
        .map(|kind| format!("            <data android:mimeType=\"{kind}\" />\n"))
        .collect();
    format!(
        "        <intent-filter>\n{actions}            <category android:name=\"android.intent.category.DEFAULT\" />\n{types}        </intent-filter>\n"
    )
}

/// `value` as a string in a `project.pbxproj`: quoted only when it holds more
/// than letters, digits, `_`, `.`, and `/`, as CocoaPods writes it.
pub fn pbxproj_string(value: &str) -> String {
    let bare = !value.is_empty()
        && !value.starts_with("___")
        && value
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | '/'));
    if bare {
        value.to_owned()
    } else {
        format!("\"{}\"", value.replace('\\', "\\\\").replace('"', "\\\""))
    }
}

/// `Info.plist` keys the installed modules require on iOS, with the package
/// that requires each.
pub fn required_info_plist_keys(modules: &[InstalledModule]) -> Vec<(String, &str)> {
    let mut keys = Vec::new();
    for module in modules {
        if !module.ir.platforms.iter().any(|id| id == "ios") {
            continue;
        }
        for key in module.required_on("ios") {
            keys.push((key, module.package.as_str()));
        }
    }
    keys
}

/// A `<uses-permission>` line for each permission the installed modules
/// require on Android and `android.permissions` lists, in name order.
fn android_permissions(config: &Config, modules: &[InstalledModule]) -> String {
    let own = template::source("native/android/app/src/main/AndroidManifest.xml");
    let permissions: BTreeSet<String> = modules
        .iter()
        .filter(|module| module.ir.platforms.iter().any(|id| id == "android"))
        .flat_map(|module| module.required_on("android"))
        .chain(config.android.permissions.iter().cloned())
        .filter(|permission| !own.contains(&format!("\"{permission}\"")))
        .collect();
    permissions
        .iter()
        .map(|permission| format!("    <uses-permission android:name=\"{permission}\" />\n"))
        .collect()
}

/// Starts of the entitlements that Apple TV does not have, which a signed app
/// may not carry there.
const IOS_ONLY_ENTITLEMENTS: &[&str] = &[
    "com.apple.developer.carplay-",
    "com.apple.developer.declared-age-range",
    "com.apple.developer.family-controls",
    "com.apple.developer.healthkit",
    "com.apple.developer.in-app-payments",
    "com.apple.developer.location.push",
    "com.apple.developer.networking.HotspotConfiguration",
    "com.apple.developer.networking.wifi-info",
    "com.apple.developer.nfc.",
    "com.apple.developer.pass-type-identifiers",
    "com.apple.developer.siri",
];

/// The app's own entitlements, and the app group it shares with the extensions
/// of its modules.
fn entitlements<'a>(
    config: &'a Config,
    modules: &[InstalledModule],
    tvos: bool,
) -> Result<BTreeMap<&'a str, Value>, Failure> {
    let mut entries: BTreeMap<&str, Value> = config
        .ios
        .entitlements
        .iter()
        .filter(|(key, _)| {
            !tvos
                || !IOS_ONLY_ENTITLEMENTS
                    .iter()
                    .any(|start| key.starts_with(start))
        })
        .map(|(key, value)| (key.as_str(), value.clone()))
        .collect();
    if extension::all(config, modules).any(|_| !tvos) {
        let groups = entries
            .entry(extension::APP_GROUPS)
            .or_insert_with(|| json!([]));
        let Some(groups) = groups.as_array_mut() else {
            return Err(Failure::new(
                "CONFIG_INVALID",
                format!(
                    "`ios.entitlements.{}` must be a list.",
                    extension::APP_GROUPS
                ),
            ));
        };
        let group = json!(extension::app_group(config));
        if !groups.contains(&group) {
            groups.push(group);
        }
    }
    Ok(entries)
}

/// Template entries of `Info.plist` the app cannot run without.
const FIXED_INFO_PLIST_KEYS: &[&str] = &[
    "RCTNewArchEnabled",
    "UIApplicationSceneManifest",
    "UILaunchStoryboardName",
];

/// Whether the app template sets `key` of `Info.plist` to a value the app
/// cannot run without.
fn is_fixed_info_plist_key(key: &str) -> bool {
    let own = template::source("native/ios/__NAME__/Info.plist");
    // A placeholder or a build setting holds the value of another key.
    FIXED_INFO_PLIST_KEYS.contains(&key)
        || native::plist_block(own, key)
            .is_some_and(|block| block.contains("__") || block.contains("$("))
}

/// The `Info.plist` entries that `ios.infoPlist`, `scheme`, `fonts`, and the
/// installed modules add. One with the key of a template entry replaces it.
fn info_plist<'a>(
    config: &'a Config,
    modules: &'a [InstalledModule],
    tvos: bool,
) -> Result<BTreeMap<&'a str, Value>, Failure> {
    let missing: Vec<String> = required_info_plist_keys(modules)
        .into_iter()
        .filter(|(key, _)| {
            !config
                .ios
                .info_plist
                .get(key)
                .is_some_and(|value| value.is_string())
        })
        .map(|(key, package)| format!("`{key}` (needed by {package})"))
        .collect();
    if !missing.is_empty() {
        return Err(Failure::new(
            "IOS_INFO_PLIST_KEY_MISSING",
            format!(
                "Set these keys under `ios.infoPlist` in crosstive.json, with the text iOS shows the user: {}.",
                missing.join(", ")
            ),
        ));
    }
    let mut entries: BTreeMap<&str, Value> = BTreeMap::new();
    for (key, value) in &config.ios.info_plist {
        if is_fixed_info_plist_key(key) {
            return Err(Failure::new(
                "CONFIG_INVALID",
                format!("`ios.infoPlist.{key}` is set by the app template and cannot be replaced."),
            ));
        }
        entries.insert(key, value.clone());
    }
    let on_ios = || {
        modules
            .iter()
            .filter(|module| module.ir.platforms.iter().any(|id| id == "ios"))
    };
    // The module that set each key, for the message when another disagrees.
    let mut setters: BTreeMap<&str, &str> = BTreeMap::new();
    for module in on_ios() {
        let package = module.package.as_str();
        for (key, value) in &module.declaration.ios.info_plist {
            if is_fixed_info_plist_key(key) {
                return Err(Failure::new(
                    "MODULE_INVALID",
                    format!(
                        "{package} sets `{key}` in Info.plist, which the app template sets and no module can replace."
                    ),
                ));
            }
            // A list holds what the app and every module put in it, such as `UIBackgroundModes`.
            if let (Some(Value::Array(set)), Value::Array(added)) =
                (entries.get_mut(key.as_str()), value)
            {
                for item in added {
                    if !set.contains(item) {
                        set.push(item.clone());
                    }
                }
                setters.insert(key, package);
                continue;
            }
            // A module's implementation relies on the value, so another one breaks it.
            let set = entries.insert(key, value.clone());
            let other = setters.insert(key, package);
            match (set, other) {
                (Some(set), Some(other)) if set != *value => {
                    return Err(Failure::new(
                        "MODULE_INVALID",
                        format!(
                            "{other} sets `{key}` in Info.plist to `{set}` and {package} sets it to `{value}`. An app cannot hold both modules."
                        ),
                    ));
                }
                (Some(set), None) if set != *value => {
                    return Err(Failure::new(
                        "CONFIG_INVALID",
                        format!(
                            "`ios.infoPlist.{key}` is set by {package} to `{value}`; remove it from crosstive.json."
                        ),
                    ));
                }
                _ => {}
            }
        }
    }
    let mut schemes: Vec<String> = config
        .scheme
        .iter()
        .chain(&config.ios.scheme)
        .cloned()
        .collect();
    for module in on_ios() {
        for scheme in &module.declaration.ios.url_schemes {
            schemes.push(module_url_scheme(scheme, module, &config.ios.info_plist)?);
        }
    }
    if extension::all(config, modules).any(|_| !tvos) {
        entries.extend(extension::shared_info_plist(config));
        let widgets = widgets::all(config, modules).iter();
        let widgets: Vec<&str> = widgets.map(|widget| widget.name.as_str()).collect();
        if !widgets.is_empty() {
            entries.insert("CrosstiveWidgets", json!(widgets));
        }
        schemes.push(extension::app_scheme(config));
    }
    let mut seen = BTreeSet::new();
    schemes.retain(|scheme| seen.insert(scheme.clone()));
    for module in on_ios() {
        for scheme in &module.declaration.ios.queried_schemes {
            const KEY: &str = "LSApplicationQueriesSchemes";
            let package = &module.package;
            let Some(list) = entries
                .entry(KEY)
                .or_insert_with(|| json!([]))
                .as_array_mut()
            else {
                return Err(match setters.get(KEY) {
                    Some(setter) => Failure::new(
                        "MODULE_INVALID",
                        format!(
                            "{setter} sets `{KEY}` in Info.plist to a value that is not a list, and {package} adds `{scheme}` to it. An app cannot hold both modules."
                        ),
                    ),
                    None => Failure::new(
                        "CONFIG_INVALID",
                        format!(
                            "`ios.infoPlist.{KEY}` must be a list: {package} adds `{scheme}` to it."
                        ),
                    ),
                });
            };
            if !list.contains(&json!(scheme)) {
                list.push(json!(scheme));
            }
        }
    }
    let fonts: Vec<&str> = config
        .fonts
        .iter()
        .map(|font| config::file_name(font))
        .collect();
    if !schemes.is_empty()
        && entries
            .insert(
                "CFBundleURLTypes",
                json!([{ "CFBundleURLSchemes": schemes }]),
            )
            .is_some()
    {
        return Err(Failure::new(
            "CONFIG_INVALID",
            "`ios.infoPlist.CFBundleURLTypes` and `scheme` set the same value; keep one.",
        ));
    }
    if !fonts.is_empty() {
        // A package can bring a font to an app that lists its own by hand.
        let Value::Array(list) = entries.entry("UIAppFonts").or_insert_with(|| json!([])) else {
            return Err(Failure::new(
                "CONFIG_INVALID",
                "`ios.infoPlist.UIAppFonts` must be a list of file names.",
            ));
        };
        for font in fonts {
            if !list.contains(&json!(font)) {
                list.push(json!(font));
            }
        }
    }
    Ok(entries)
}

/// A URL scheme of `module` with the text of each `${Key}` it names.
fn module_url_scheme(
    scheme: &str,
    module: &InstalledModule,
    info_plist: &BTreeMap<String, Value>,
) -> Result<String, Failure> {
    let package = &module.package;
    let mut keys = Vec::new();
    let filled = project::fill_placeholders(scheme, ("${", '}'), |key| {
        keys.push(format!("`{key}`"));
        Some(info_plist.get(key)?.as_str()?.to_owned())
    });
    let Some(filled) = filled else {
        return Err(Failure::new(
            "IOS_INFO_PLIST_KEY_MISSING",
            format!(
                "Set {} under `ios.infoPlist` in crosstive.json, as text: {package} puts it in the URL scheme `{scheme}`.",
                keys.last().map_or("the key", String::as_str)
            ),
        ));
    };
    if !project::is_scheme_with_build_settings(&filled) {
        return Err(Failure::new(
            "CONFIG_INVALID",
            format!(
                "{package} makes the URL scheme `{filled}` from `{scheme}` and {} of `ios.infoPlist`. A scheme starts with a letter and holds only letters, digits, `+`, `-`, and `.`; correct the text in crosstive.json.",
                keys.join(", ")
            ),
        ));
    }
    Ok(filled)
}

/// Fails when an installed module reads a value the app does not set: Gradle
/// would stop later, without saying where the value goes.
fn check_android_values(config: &Config, modules: &[InstalledModule]) -> Result<(), Failure> {
    let missing: Vec<String> = modules
        .iter()
        .flat_map(|module| {
            let values = module.declaration.android.values.iter();
            values.map(move |name| (name, &module.package))
        })
        .filter(|(name, _)| !config.android.values.contains_key(*name))
        .map(|(name, package)| format!("`{name}` (needed by {package})"))
        .collect();
    if missing.is_empty() {
        return Ok(());
    }
    Err(Failure::new(
        "ANDROID_VALUE_MISSING",
        format!(
            "Set these under `android.values` in crosstive.json: {}.",
            missing.join(", ")
        ),
    ))
}

/// The files that the record in `directory` says the last build wrote there.
fn recorded(directory: &Path) -> Option<Vec<String>> {
    let record = project::read_json(&directory.join(RECORD))?;
    Some(
        record["files"]
            .as_array()?
            .iter()
            .filter_map(|file| file.as_str())
            // A path that leaves the directory is not one a build wrote.
            .filter(|file| config::is_relative_path(file))
            .map(str::to_owned)
            .collect(),
    )
}

/// What must change under `root` for `platform` to match `files`.
pub fn plan(root: &Path, platform: &str, files: &[Rendered]) -> Result<Vec<Change>, Failure> {
    let directory = root.join(platform);
    let previous = recorded(&directory);
    if previous.is_none() && directory.exists() {
        return Err(Failure::new(
            "NATIVE_DIR_NOT_MANAGED",
            format!(
                "{platform}/ exists but Crosstive did not create it. Keep maintaining it by hand, or replace it with `npx crosstive build {platform} --no-compile --clean --yes`."
            ),
        ));
    }
    let mut changes = Vec::new();
    let rendered: BTreeSet<&str> = files.iter().map(|file| file.path.as_str()).collect();
    // Still what was rendered, whatever `pod install` did to it since.
    let kept = files
        .iter()
        .find(|file| file.path.ends_with(XCODE_PROJECT))
        .and_then(|project| {
            let current = mark(&fs::read(root.join(&project.path)).ok()?)?;
            Some(Some(current) == mark(&project.bytes))
        })
        .unwrap_or(false);
    let unchanged = |file: &Rendered| kept && edited_by_pod_install(&file.path);
    let stale: Vec<String> = previous
        .unwrap_or_default()
        .iter()
        .map(|old| format!("{platform}/{old}"))
        .filter(|path| !rendered.contains(path.as_str()) && root.join(path).is_file())
        .collect();
    for file in files {
        // Where the disk ignores case, `ios/MyApp` is still there as `ios/Myapp`.
        if stale.iter().any(|old| old.eq_ignore_ascii_case(&file.path)) {
            changes.push(Change {
                path: file.path.clone(),
                kind: "created",
            });
            continue;
        }
        match fs::read(root.join(&file.path)) {
            Ok(current) if current == file.bytes || unchanged(file) => {}
            Ok(_) => changes.push(Change {
                path: file.path.clone(),
                kind: "updated",
            }),
            Err(_) => changes.push(Change {
                path: file.path.clone(),
                kind: "created",
            }),
        }
    }
    changes.extend(stale.into_iter().map(|path| Change {
        path,
        kind: "removed",
    }));
    changes.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(changes)
}

/// Writes and removes the files `changes` names.
pub fn apply(root: &Path, files: &[Rendered], changes: &[Change]) -> Result<(), Failure> {
    let (removed, written): (Vec<&Change>, Vec<&Change>) =
        changes.iter().partition(|change| change.kind == "removed");
    // Removals first: a name that changed only in case is one file on most Macs.
    for change in removed {
        let path = root.join(&change.path);
        match fs::remove_file(&path) {
            Err(error) if error.kind() != ErrorKind::NotFound => {
                return Err(Failure::io(&path, &error));
            }
            _ => {}
        }
        if let Some(project) = change.path.strip_suffix(".xcodeproj/project.pbxproj") {
            remove_xcode_project(root, project)?;
        }
        // A renamed app or package leaves its old directories empty.
        let mut parent = path.parent();
        while let Some(directory) = parent {
            if directory == root || fs::remove_dir(directory).is_err() {
                break;
            }
            parent = directory.parent();
        }
    }
    for change in written {
        let file = files
            .iter()
            .find(|file| file.path == change.path)
            .expect("a change names a rendered file");
        write(root, file)?;
    }
    Ok(())
}

/// Removes what Xcode and CocoaPods keep beside a project that was renamed.
/// `pod install` and `run-ios` cannot choose between two projects.
fn remove_xcode_project(root: &Path, project: &str) -> Result<(), Failure> {
    for extension in ["xcodeproj", "xcworkspace"] {
        let directory = root.join(format!("{project}.{extension}"));
        if directory.is_dir() {
            fs::remove_dir_all(&directory).map_err(|error| Failure::io(&directory, &error))?;
        }
    }
    Ok(())
}

/// Writes one rendered file under `root`.
pub fn write(root: &Path, file: &Rendered) -> Result<(), Failure> {
    let path = root.join(&file.path);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|error| Failure::io(parent, &error))?;
    }
    fs::write(&path, &file.bytes).map_err(|error| Failure::io(&path, &error))?;
    #[cfg(unix)]
    if file.executable {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&path, fs::Permissions::from_mode(0o755))?;
    }
    Ok(())
}

/// `ios/`, `android/ and ios/`, `android/, ios/, and web/`.
/// Build caches that a changed native project makes stale. React Native's
/// Gradle plugin reruns autolinking only when a lockfile changes, so a new
/// `android.package` would otherwise build against the old one.
const STALE_CACHES: &[(&str, &str)] = &[("android", "android/build/generated/autolinking")];

fn remove_stale_caches(root: &Path, platform: &str) -> Result<(), Failure> {
    for (_, cache) in STALE_CACHES.iter().filter(|(owner, _)| *owner == platform) {
        let directory = root.join(cache);
        if directory.exists() {
            fs::remove_dir_all(directory)?;
        }
    }
    Ok(())
}

/// The platforms an app builds: tvOS only on react-native-tvos.
pub fn app_platforms(root: &Path) -> Vec<&'static str> {
    let tvos = project::uses_react_native_tvos(root);
    PLATFORMS
        .iter()
        .copied()
        .filter(|platform| *platform != "tvos" || tvos)
        .collect()
}

/// Makes the native directory of `platform` match the app and returns what
/// changed.
pub fn update(root: &Path, platform: &str) -> Result<Vec<Change>, Failure> {
    let config = Config::load(root)?;
    let modules = project::installed_modules(root)?;
    let files = render(root, &config, &modules, platform)?;
    let changes = plan(root, platform, &files)?;
    apply(root, &files, &changes)?;
    if !changes.is_empty() {
        remove_stale_caches(root, platform)?;
    }
    Ok(changes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sets_gradle_properties_in_place_or_at_the_end() {
        let properties = BTreeMap::from([
            ("b".to_owned(), "2".to_owned()),
            ("c".to_owned(), "x\\y".to_owned()),
        ]);
        assert_eq!(
            gradle_properties("a=1\n# b=0\nb=1\n", &properties),
            "a=1\n# b=0\nb=2\nc=x\\\\y\n"
        );
    }

    #[test]
    fn quotes_a_pbxproj_string_only_when_cocoapods_would() {
        assert_eq!(pbxproj_string("com.example.app"), "com.example.app");
        assert_eq!(pbxproj_string("dev.hyo.my-app"), "\"dev.hyo.my-app\"");
        assert_eq!(pbxproj_string(""), "\"\"");
    }
}
