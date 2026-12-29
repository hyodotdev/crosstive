//! Runs the built `crosstive` binary in temporary directories and checks
//! what it writes, what it prints with `--json`, and how it exits.
//!
//! `UPDATE_GOLDEN=1 cargo test -p crosstive-cli` rewrites `tests/golden/`.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicUsize, Ordering};

use serde_json::{Value, json};

/// A directory removed when the test ends.
struct Temp(PathBuf);

impl Temp {
    fn new() -> Self {
        static NEXT: AtomicUsize = AtomicUsize::new(0);
        let path = std::env::temp_dir().join(format!(
            "crosstive-cli-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&path).unwrap();
        // macOS reaches its temporary directory through a symlink.
        Self(path.canonicalize().unwrap())
    }

    fn path(&self, relative: &str) -> PathBuf {
        self.0.join(relative)
    }

    fn write(&self, relative: &str, content: &str) {
        let path = self.path(relative);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, content).unwrap();
    }

    fn read(&self, relative: &str) -> String {
        fs::read_to_string(self.path(relative)).unwrap_or_else(|_| panic!("{relative} exists"))
    }

    /// Every file under `relative`, as sorted `/`-separated paths.
    fn files(&self, relative: &str) -> Vec<String> {
        fn walk(directory: &Path, root: &Path, out: &mut Vec<String>) {
            for entry in fs::read_dir(directory).unwrap() {
                let path = entry.unwrap().path();
                if path.is_dir() {
                    walk(&path, root, out);
                } else {
                    let relative = path.strip_prefix(root).unwrap();
                    out.push(relative.to_string_lossy().replace('\\', "/"));
                }
            }
        }
        let root = self.path(relative);
        let mut files = Vec::new();
        walk(&root, &root, &mut files);
        files.sort();
        files
    }
}

impl Drop for Temp {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

struct Run {
    code: i32,
    stdout: String,
    stderr: String,
}

impl Run {
    /// The `--json` envelope: stdout holds one JSON object and nothing else.
    fn envelope(&self) -> Value {
        serde_json::from_str(&self.stdout)
            .unwrap_or_else(|_| panic!("stdout is not one JSON object: {}", self.stdout))
    }

    fn data(&self) -> Value {
        let envelope = self.envelope();
        assert_eq!(envelope["ok"], true, "{}", self.stdout);
        envelope["data"].clone()
    }

    fn error_code(&self) -> String {
        let envelope = self.envelope();
        assert_eq!(envelope["ok"], false, "{}", self.stdout);
        envelope["error"]["code"].as_str().unwrap().to_owned()
    }
}

/// Runs `crosstive <arguments>` in `directory` with no tool on PATH.
fn crosstive(directory: &Path, arguments: &[&str]) -> Run {
    crosstive_with(directory, arguments, &[("PATH", "")])
}

fn crosstive_with(directory: &Path, arguments: &[&str], environment: &[(&str, &str)]) -> Run {
    let output = Command::new(env!("CARGO_BIN_EXE_crosstive"))
        .args(arguments)
        .current_dir(directory)
        .env_remove("npm_config_user_agent")
        // A fixed runtime version, so a release does not change the goldens.
        .env("CROSSTIVE_PACKAGE_VERSION", "0.0.0")
        .env_remove("ANDROID_HOME")
        .env_remove("ANDROID_SDK_ROOT")
        .envs(environment.iter().copied())
        .output()
        .expect("the binary runs");
    Run {
        code: output.status.code().expect("an exit code"),
        stdout: String::from_utf8(output.stdout).unwrap(),
        stderr: String::from_utf8(output.stderr).unwrap(),
    }
}

/// A directory of tools that do nothing, in place of Node.js and CocoaPods,
/// so a build reaches the compiler without them. Not on Windows, where the
/// real tools are used.
fn stand_ins() -> String {
    static DIRECTORY: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    DIRECTORY
        .get_or_init(|| {
            let directory = std::env::temp_dir().join(format!("cts-tools-{}", std::process::id()));
            fs::create_dir_all(&directory).unwrap();
            #[cfg(unix)]
            for tool in ["node", "pod"] {
                use std::os::unix::fs::PermissionsExt;
                fs::write(directory.join(tool), "#!/bin/sh\n").unwrap();
                fs::set_permissions(directory.join(tool), fs::Permissions::from_mode(0o755))
                    .unwrap();
            }
            match cfg!(unix) {
                true => directory.to_string_lossy().into_owned(),
                false => std::env::var("PATH").unwrap_or_default(),
            }
        })
        .clone()
}

/// Runs `crosstive build <platform> --no-compile <flags>`: the build up to
/// the compiler.
fn build(app: &Path, platform: &str, flags: &[&str]) -> Run {
    build_with(app, platform, flags, &[])
}

fn build_with(app: &Path, platform: &str, flags: &[&str], environment: &[(&str, &str)]) -> Run {
    let tools = stand_ins();
    let mut arguments = vec!["build", platform, "--no-compile"];
    arguments.extend(flags);
    let mut all = vec![("PATH", tools.as_str())];
    all.extend(environment);
    crosstive_with(app, &arguments, &all)
}

/// The platforms of an app `create` wrote.
const NEW_APP: [&str; 3] = ["android", "ios", "web"];

/// Builds every platform of a new app up to the compiler and returns one
/// run: the first that stopped on an error, or all of them joined.
fn build_all(app: &Path, flags: &[&str]) -> Run {
    build_all_with(app, flags, &[])
}

fn build_all_with(app: &Path, flags: &[&str], environment: &[(&str, &str)]) -> Run {
    let json = flags.contains(&"--json");
    let mut joined = Run {
        code: 0,
        stdout: String::new(),
        stderr: String::new(),
    };
    let mut changes = Vec::new();
    let mut modules = Value::Null;
    for platform in NEW_APP {
        let run = build_with(app, platform, flags, environment);
        let stopped = match json {
            true => run.envelope()["ok"] == false,
            false => run.code != 0 && run.stdout.is_empty(),
        };
        if stopped {
            return run;
        }
        joined.code = joined.code.max(run.code);
        if json {
            let data = run.data();
            changes.extend(data["changes"].as_array().unwrap().iter().cloned());
            modules = data["modules"].clone();
        } else {
            joined.stdout.push_str(&run.stdout);
        }
    }
    if json {
        let data = json!({ "platforms": NEW_APP, "modules": modules, "changes": changes });
        joined.stdout = json!({ "ok": true, "data": data }).to_string();
    }
    joined
}

fn repository() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("../..")
}

/// Compares `actual` with `tests/golden/<name>`.
fn golden(name: &str, actual: &str) {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("tests/golden")
        .join(name);
    if std::env::var_os("UPDATE_GOLDEN").is_some() {
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(&path, actual).unwrap();
        return;
    }
    let expected = fs::read_to_string(&path)
        .unwrap_or_else(|_| panic!("{name} is missing; run with UPDATE_GOLDEN=1"));
    assert_eq!(actual, expected, "{name} differs; run with UPDATE_GOLDEN=1");
}

fn pretty(value: &Value) -> String {
    let mut text = serde_json::to_string_pretty(value).unwrap();
    text.push('\n');
    text
}

/// Creates the app `MyApp` in `temp/my-app` and returns its directory.
fn create_app(temp: &Temp) -> PathBuf {
    let run = crosstive(&temp.0, &["create", "my-app"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    temp.path("my-app")
}

/// Puts `package` into the app's `node_modules` and `dependencies`.
fn install(app: &Path, package: &str, version: &str, files: &[(&str, String)]) {
    let directory = app.join("node_modules").join(package);
    fs::create_dir_all(&directory).unwrap();
    for (path, content) in files {
        let target = directory.join(path);
        fs::create_dir_all(target.parent().unwrap()).unwrap();
        fs::write(target, content).unwrap();
    }
    if !files.iter().any(|(path, _)| *path == "package.json") {
        let manifest = json!({ "name": package, "version": version });
        fs::write(directory.join("package.json"), pretty(&manifest)).unwrap();
    }
    let manifest_path = app.join("package.json");
    let mut manifest: Value =
        serde_json::from_str(&fs::read_to_string(&manifest_path).unwrap()).unwrap();
    manifest["dependencies"][package] = version.into();
    fs::write(manifest_path, pretty(&manifest)).unwrap();
}

/// Installs everything `package.json` names as an empty package, so the app
/// counts as installed.
fn install_dependencies(app: &Path) {
    let manifest: Value =
        serde_json::from_str(&fs::read_to_string(app.join("package.json")).unwrap()).unwrap();
    for table in ["dependencies", "devDependencies"] {
        for (package, version) in manifest[table].as_object().unwrap() {
            if !app.join("node_modules").join(package).exists() {
                install(app, package, version.as_str().unwrap(), &[]);
            }
        }
    }
}

/// Installs a generator fixture as the module `@crosstive/<fixture>`.
fn install_module(app: &Path, fixture: &str, runtime_range: &str) {
    let ir = fs::read_to_string(
        repository()
            .join("specs/module-spec/fixtures")
            .join(fixture)
            .join("spec.ir.json"),
    )
    .unwrap();
    let package = format!("@crosstive/{fixture}");
    let manifest = json!({
        "name": package,
        "version": "1.2.0",
        "peerDependencies": { "crosstive": runtime_range },
    });
    install(
        app,
        &package,
        "1.2.0",
        &[
            ("package.json", pretty(&manifest)),
            ("spec.ir.json", ir),
            (
                "crosstive-module.json",
                "{ \"status\": \"implemented\" }\n".into(),
            ),
        ],
    );
}

/// A created app with its dependencies and the `host` module installed, and
/// the usage description `host` requires.
fn app_with_module(temp: &Temp) -> PathBuf {
    let app = create_app(temp);
    install_dependencies(&app);
    install_module(&app, "host", "0.0.0");
    let mut config: Value =
        serde_json::from_str(&fs::read_to_string(app.join("crosstive.json")).unwrap()).unwrap();
    config["ios"]["infoPlist"]["NSCameraUsageDescription"] =
        "Scans the code on your ticket.".into();
    fs::write(app.join("crosstive.json"), pretty(&config)).unwrap();
    app
}

fn finding<'a>(data: &'a Value, id: &str) -> &'a Value {
    data["findings"]
        .as_array()
        .unwrap()
        .iter()
        .find(|finding| finding["id"] == id)
        .unwrap_or_else(|| panic!("no finding {id} in {data}"))
}

fn finding_ids(data: &Value) -> Vec<&str> {
    data["findings"]
        .as_array()
        .unwrap()
        .iter()
        .map(|finding| finding["id"].as_str().unwrap())
        .collect()
}

// create

#[test]
fn create_writes_the_app_from_the_template() {
    let temp = Temp::new();
    let run = crosstive(
        &temp.0,
        &["create", "my-app", "--package-manager", "bun", "--json"],
    );
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert_eq!(run.stderr, "");
    let data = run.data();
    assert_eq!(data["name"], "MyApp");
    assert_eq!(data["nextSteps"][1], "bun install");

    let files = temp.files("my-app");
    assert_eq!(json!(files), data["files"]);
    golden("create/files.txt", &(files.join("\n") + "\n"));
    for (file, name) in [
        ("crosstive.json", "crosstive.json"),
        ("package.json", "package.json"),
        ("index.js", "index.js"),
        ("ios/MyApp/Info.plist", "Info.plist"),
        ("ios/.crosstive-native.json", "ios-record.json"),
        ("android/app/build.gradle", "app-build.gradle"),
        (
            "android/app/src/main/AndroidManifest.xml",
            "AndroidManifest.xml",
        ),
        ("android/app/src/main/res/values/strings.xml", "strings.xml"),
        (
            "android/app/src/main/java/com/example/myapp/MainApplication.kt",
            "MainApplication.kt",
        ),
    ] {
        golden(
            &format!("create/{name}"),
            &temp.read(&format!("my-app/{file}")),
        );
    }
    // No placeholder survives rendering.
    for file in &files {
        assert!(!file.contains("__"), "{file}");
        if let Ok(text) = fs::read_to_string(temp.path("my-app").join(file)) {
            for token in [
                "__NAME__",
                "__VERSION__",
                "__ANDROID_",
                "__IOS_",
                "__DISPLAY_",
                "__PACKAGE_",
                "__CROSSTIVE_",
                "__INFO_",
            ] {
                assert!(!text.contains(token), "{file} keeps {token}");
            }
        }
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let mode = fs::metadata(temp.path("my-app/android/gradlew"))
            .unwrap()
            .permissions()
            .mode();
        assert_eq!(mode & 0o111, 0o111);
    }
}

/// An iOS build puts package sources under `ios/build/`, which fail the app's
/// own type check.
#[test]
fn create_keeps_build_output_out_of_the_type_check() {
    let temp = Temp::new();
    let tsconfig = fs::read_to_string(create_app(&temp).join("tsconfig.json")).unwrap();
    let exclude = tsconfig
        .lines()
        .find(|line| line.contains("\"exclude\""))
        .unwrap();
    for directory in ["android", "ios", "tvos", "web"] {
        assert!(exclude.contains(&format!("\"{directory}\"")), "{exclude}");
    }
}

#[test]
fn create_asks_before_writing_into_a_directory_with_files() {
    let temp = Temp::new();
    temp.write("my-app/notes.txt", "keep");
    let run = crosstive(&temp.0, &["create", "my-app", "--json"]);
    assert_eq!(run.code, 3);
    assert_eq!(run.error_code(), "CONFIRMATION_REQUIRED");
    assert_eq!(temp.files("my-app"), ["notes.txt"]);

    let run = crosstive(&temp.0, &["create", "my-app", "--yes"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(run.stdout.starts_with("Created MyApp in my-app"));
    assert!(run.stdout.contains("  npm install\n"));
    assert_eq!(temp.read("my-app/notes.txt"), "keep");
    assert!(temp.path("my-app/crosstive.json").is_file());
}

#[test]
fn create_rejects_a_directory_name_that_gives_no_app_name() {
    let temp = Temp::new();
    let run = crosstive(&temp.0, &["create", "2048", "--json"]);
    assert_eq!(run.code, 2);
    assert_eq!(run.error_code(), "INVALID_USAGE");
    assert!(!temp.path("2048").exists());
}

// build

#[test]
fn build_applies_config_changes_and_is_safe_to_rerun() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    let run = build_all(&app, &["--check", "--json"]);
    assert_eq!(run.code, 0, "{}", run.stdout);
    assert_eq!(run.data()["changes"], json!([]));

    temp.write(
        "my-app/crosstive.json",
        r#"{
  "name": "MyApp",
  "displayName": "Tom & Jerry's",
  "version": "2.1.0",
  "ios": { "bundleIdentifier": "dev.hyo.my-demo", "buildNumber": "42" },
  "android": { "package": "dev.hyo.demo", "versionCode": 42 }
}
"#,
    );
    let check = build_all(&app, &["--check", "--json"]);
    assert_eq!(check.code, 1);
    let changes = check.data()["changes"].clone();
    golden("native/changes.json", &pretty(&changes));
    assert!(
        temp.path("my-app/android/app/src/main/java/com/example/myapp")
            .is_dir()
    );

    let apply = build_all(&app, &["--json"]);
    assert_eq!(apply.code, 0, "{}", apply.stdout);
    assert_eq!(apply.data()["changes"], changes);
    assert!(
        !temp
            .path("my-app/android/app/src/main/java/com/example")
            .exists()
    );
    assert!(
        temp.path("my-app/android/app/src/main/java/dev/hyo/demo/MainActivity.kt")
            .is_file()
    );
    let strings = temp.read("my-app/android/app/src/main/res/values/strings.xml");
    assert!(
        strings.contains(r#"<string name="app_name">Tom &amp; Jerry\'s</string>"#),
        "{strings}"
    );
    let plist = temp.read("my-app/ios/MyApp/Info.plist");
    assert!(plist.contains("<string>Tom &amp; Jerry's</string>"));
    let project = temp.read("my-app/ios/MyApp.xcodeproj/project.pbxproj");
    // Quoted only because of the hyphen, as `pod install` rewrites it.
    assert!(project.contains("PRODUCT_BUNDLE_IDENTIFIER = \"dev.hyo.my-demo\";"));
    assert!(project.contains("MARKETING_VERSION = 2.1.0;"));
    assert!(project.contains("CURRENT_PROJECT_VERSION = 42;"));
    let gradle = temp.read("my-app/android/app/build.gradle");
    assert!(gradle.contains("versionCode 42") && gradle.contains("versionName \"2.1.0\""));

    let again = build_all(&app, &[]);
    assert_eq!(again.code, 0);
    assert_eq!(
        again.stdout,
        "android/: up to date.\nios/: up to date.\nweb/: up to date.\n"
    );
}

/// Writes a `width`×`height` PNG of one color under the app.
fn write_png(app: &Path, path: &str, width: u32, height: u32) {
    let target = app.join(path);
    fs::create_dir_all(target.parent().unwrap()).unwrap();
    image::RgbaImage::from_pixel(width, height, image::Rgba([30, 144, 255, 255]))
        .save(target)
        .unwrap();
}

/// Width and height of a PNG the app holds.
fn png_size(app: &Path, path: &str) -> (u32, u32) {
    image::image_dimensions(app.join(path)).unwrap()
}

const NATIVE_CONFIG: &str = r##"{
  "name": "MyApp",
  "scheme": ["myapp"],
  "orientation": "landscape",
  "icon": "assets/icon.png",
  "alternateIcons": {
    "dark": {
      "icon": "assets/dark.png",
      "adaptiveIcon": { "foregroundImage": "assets/adaptive.png", "backgroundColor": "#000000" }
    }
  },
  "splash": { "backgroundColor": "#1E90FF", "image": "assets/splash.png", "imageWidth": 100 },
  "ios": {
    "infoPlist": {
      "ITSAppUsesNonExemptEncryption": false,
      "UIBackgroundModes": ["audio", "fetch"]
    },
    "entitlements": {
      "com.apple.developer.associated-domains": ["applinks:example.com"]
    },
    "files": ["firebase/GoogleService-Info.plist"]
  },
  "android": {
    "adaptiveIcon": { "foregroundImage": "assets/adaptive.png", "backgroundColor": "#FFFFFF" },
    "permissions": ["android.permission.CAMERA"],
    "metaData": { "com.example.API_KEY": "a&b" },
    "files": ["firebase/google-services.json"],
    "gradlePlugins": [
      { "id": "com.google.gms.google-services", "classpath": "com.google.gms:google-services:4.4.2" }
    ]
  }
}
"##;

/// Writes a 432-pixel PNG under the app, of `color` in a square that leaves a border transparent.
fn write_shape(app: &Path, path: &str, color: [u8; 3]) {
    let [red, green, blue] = color;
    image::RgbaImage::from_fn(432, 432, |x, y| {
        let inside = (100..332).contains(&x) && (100..332).contains(&y);
        image::Rgba([red, green, blue, if inside { 255 } else { 0 }])
    })
    .save(app.join(path))
    .unwrap();
}

/// npm and Yarn keep the packages of a monorepo in a directory above the app.
#[test]
fn build_finds_the_packages_of_a_monorepo() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    let project = "my-app/ios/MyApp.xcodeproj/project.pbxproj";
    assert_eq!(build_all(&app, &[]).code, 0);
    assert!(
        temp.read(project)
            .contains("$SRCROOT/../node_modules/crosstive/bin/")
    );

    fs::rename(app.join("node_modules"), temp.path("node_modules")).unwrap();
    let run = build_all(&app, &["--json"]);
    assert_eq!(run.code, 0, "{}", run.stdout);
    let project = temp.read(project);
    assert!(project.contains("$SRCROOT/../../node_modules/crosstive/bin/"));
    assert!(project.contains("${PODS_ROOT}/../../../node_modules/react-native\""));
    assert!(!project.contains("$SRCROOT/../node_modules/"));
}

#[test]
fn build_writes_every_layer_of_an_icon() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    write_png(&app, "assets/icon.png", 1024, 1024);
    write_shape(&app, "assets/shape.png", [255, 0, 0]);
    temp.write("my-app/assets/app.icon/icon.json", "{}\n");
    temp.write("my-app/assets/app.icon/Assets/a b.svg", "<svg/>\n");
    temp.write("my-app/assets/app.icon/.DS_Store", "x");
    let config = |adaptive: &str| {
        format!(
            r##"{{ "name": "MyApp", "icon": "assets/icon.png", "ios": {{ "icon": "assets/app.icon" }}, "android": {{ "adaptiveIcon": {{ "foregroundImage": "assets/shape.png", {adaptive} }} }} }}"##
        )
    };
    let images =
        r##""backgroundImage": "assets/shape.png", "monochromeImage": "assets/shape.png""##;
    let color = r##""backgroundColor": "#0000FF""##;
    temp.write(
        "my-app/crosstive.json",
        &config(&format!("{color}, {images}")),
    );
    let run = build_all(&app, &["--json"]);
    assert_eq!(run.code, 0, "{}", run.stdout);

    let icon = "my-app/ios/MyApp/AppIcon.icon";
    assert_eq!(temp.files(icon), ["Assets/a b.svg", "icon.json"]);
    let project = temp.read("my-app/ios/MyApp.xcodeproj/project.pbxproj");
    assert_whole_objects(&project);
    assert_eq!(project.matches("AppIcon.icon in Resources */").count(), 2);
    assert!(project.contains("lastKnownFileType = folder.iconcomposer.icon;"));
    // Xcode takes one of the two, so the PNG is not written.
    assert!(
        !app.join("ios/MyApp/Images.xcassets/AppIcon.appiconset/AppIcon.png")
            .exists()
    );

    let res = "android/app/src/main/res";
    let xml = temp.read(&format!("my-app/{res}/mipmap-anydpi-v26/ic_launcher.xml"));
    assert!(xml.contains("<background android:drawable=\"@mipmap/ic_launcher_background\" />"));
    assert!(xml.contains("<monochrome android:drawable=\"@mipmap/ic_launcher_monochrome\" />"));
    let layer = |name: &str| {
        let path = format!("{res}/mipmap-xxxhdpi/ic_launcher_{name}.png");
        image::open(app.join(path)).unwrap().to_rgba8()
    };
    // The image is drawn on the color.
    assert_eq!(layer("background").get_pixel(0, 0).0, [0, 0, 255, 255]);
    assert_eq!(layer("background").get_pixel(216, 216).0, [255, 0, 0, 255]);
    assert_eq!(layer("monochrome").get_pixel(0, 0).0[3], 0);
    let color_file = app.join(format!("{res}/values/ic_launcher_background.xml"));
    assert!(!color_file.exists());
    assert_eq!(png_size(&app, "web/icon.png"), (192, 192));
    assert!(
        temp.read("my-app/web/index.html")
            .contains("href=\"/icon.png\"")
    );

    // Back to a color: the images go, and the file of the color comes back.
    temp.write("my-app/crosstive.json", &config(color));
    let run = build_all(&app, &["--json"]);
    assert_eq!(run.code, 0, "{}", run.stdout);
    assert!(color_file.exists());
    let monochrome = format!("{res}/mipmap-mdpi/ic_launcher_monochrome.png");
    assert!(!app.join(monochrome).exists());

    let full = r##""backgroundColor": "#0000FF", "monochromeImage": "assets/icon.png""##;
    let not_an_icon = config(color).replace("app.icon", "none.icon");
    for (text, message) in [
        (config(full), "must have a transparent background"),
        (not_an_icon, "is not an Icon Composer file"),
    ] {
        temp.write("my-app/crosstive.json", &text);
        let run = build_all(&app, &["--json"]);
        assert_eq!(run.code, 1);
        assert!(run.stdout.contains("CONFIG_INVALID"), "{}", run.stdout);
        assert!(run.stdout.contains(message), "{}", run.stdout);
    }
}

/// Fails when an object of a pbxproj was torn apart: Xcode does not open such a
/// project. An attribute follows the first line of an object.
fn assert_whole_objects(project: &str) {
    let mut lines = project.lines();
    while let Some(line) = lines.next() {
        if line.starts_with("\t\t") && !line.starts_with("\t\t\t") && line.ends_with("= {") {
            let next = lines.next().unwrap_or_default();
            assert!(next.starts_with("\t\t\t"), "{line}\n{next}");
        }
    }
}

#[test]
fn build_writes_the_native_settings_of_crosstive_json() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    write_png(&app, "assets/icon.png", 1024, 1024);
    write_png(&app, "assets/dark.png", 1024, 1024);
    write_png(&app, "assets/adaptive.png", 432, 432);
    write_png(&app, "assets/splash.png", 400, 200);
    temp.write("my-app/firebase/GoogleService-Info.plist", "<plist/>\n");
    temp.write("my-app/firebase/google-services.json", "{}\n");
    temp.write("my-app/crosstive.json", NATIVE_CONFIG);

    let run = build_all(&app, &["--json"]);
    assert_eq!(run.code, 0, "{}", run.stdout);
    golden(
        "native/native-Info.plist",
        &temp.read("my-app/ios/MyApp/Info.plist"),
    );
    golden(
        "native/native-AndroidManifest.xml",
        &temp.read("my-app/android/app/src/main/AndroidManifest.xml"),
    );
    golden(
        "native/native-LaunchScreen.storyboard",
        &temp.read("my-app/ios/MyApp/LaunchScreen.storyboard"),
    );
    assert_eq!(
        temp.read("my-app/ios/MyApp/MyApp.entitlements"),
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n<plist version=\"1.0\">\n<dict>\n\t<key>com.apple.developer.associated-domains</key>\n\t<array>\n\t\t<string>applinks:example.com</string>\n\t</array>\n</dict>\n</plist>\n"
    );
    let project = temp.read("my-app/ios/MyApp.xcodeproj/project.pbxproj");
    assert_whole_objects(&project);
    assert_eq!(
        project
            .matches("CODE_SIGN_ENTITLEMENTS = MyApp/MyApp.entitlements;")
            .count(),
        2
    );
    assert_eq!(
        project
            .matches("GoogleService-Info.plist in Resources */")
            .count(),
        2
    );
    assert_eq!(
        temp.read("my-app/ios/MyApp/GoogleService-Info.plist"),
        "<plist/>\n"
    );
    assert_eq!(temp.read("my-app/android/app/google-services.json"), "{}\n");

    let catalog = "ios/MyApp/Images.xcassets";
    assert_eq!(
        png_size(&app, &format!("{catalog}/AppIcon.appiconset/AppIcon.png")),
        (1024, 1024)
    );
    assert_eq!(
        png_size(&app, &format!("{catalog}/dark.appiconset/dark.png")),
        (1024, 1024)
    );
    assert_eq!(
        project
            .matches("ASSETCATALOG_COMPILER_INCLUDE_ALL_APPICON_ASSETS = YES;")
            .count(),
        2
    );
    assert_eq!(
        png_size(
            &app,
            &format!("{catalog}/SplashImage.imageset/SplashImage@3x.png")
        ),
        (300, 150)
    );
    let res = "android/app/src/main/res";
    assert_eq!(
        png_size(&app, &format!("{res}/mipmap-hdpi/ic_launcher.png")),
        (72, 72)
    );
    assert_eq!(
        png_size(&app, &format!("{res}/mipmap-xxxhdpi/ic_launcher_round.png")),
        (192, 192)
    );
    assert_eq!(
        png_size(
            &app,
            &format!("{res}/mipmap-xxhdpi/ic_launcher_foreground.png")
        ),
        (324, 324)
    );
    assert_eq!(
        png_size(&app, &format!("{res}/mipmap-mdpi/app_icon_dark_round.png")),
        (48, 48)
    );
    assert!(
        temp.read(&format!("my-app/{res}/mipmap-anydpi-v26/app_icon_dark.xml"))
            .contains("@color/app_icon_dark_background")
    );
    assert_eq!(
        png_size(&app, &format!("{res}/drawable-xxxhdpi/splash_image.png")),
        (400, 200)
    );
    assert!(
        temp.read(&format!("my-app/{res}/drawable/splash_screen.xml"))
            .contains("android:height=\"50dp\"")
    );
    assert!(
        temp.read(&format!("my-app/{res}/values-v31/styles.xml"))
            .contains("@drawable/splash_image")
    );
    assert!(
        temp.read(&format!("my-app/{res}/values/styles.xml"))
            .contains("<style name=\"SplashTheme\"")
    );
    assert!(
        temp.read(&format!("my-app/{res}/mipmap-anydpi-v26/ic_launcher.xml"))
            .contains("ic_launcher_foreground")
    );
    let activity = temp.read("my-app/android/app/src/main/java/com/example/myapp/MainActivity.kt");
    assert!(
        activity.contains("import android.os.Bundle\n")
            && activity.contains("setTheme(R.style.AppTheme)")
    );
    assert!(
        temp.read("my-app/android/build.gradle")
            .contains("classpath(\"com.google.gms:google-services:4.4.2\")")
    );
    assert!(
        temp.read("my-app/android/app/build.gradle")
            .contains("apply plugin: \"com.google.gms.google-services\"\n")
    );
    for platform in ["ios", "android"] {
        for file in temp.files(&format!("my-app/{platform}")) {
            if let Ok(text) =
                fs::read_to_string(temp.path(&format!("my-app/{platform}")).join(&file))
            {
                assert!(
                    !text.contains("__SPLASH")
                        && !text.contains("__ANDROID_")
                        && !text.contains("__IOS_"),
                    "{file}"
                );
            }
        }
    }

    let again = build_all(&app, &[]);
    assert_eq!(
        again.stdout,
        "android/: up to date.\nios/: up to date.\nweb/: up to date.\n"
    );

    // Dropping the settings brings back the template's files and removes the rest.
    temp.write("my-app/crosstive.json", "{ \"name\": \"MyApp\" }\n");
    let reset = build_all(&app, &[]);
    assert_eq!(reset.code, 0, "{}", reset.stdout);
    assert!(!temp.path("my-app/ios/MyApp/MyApp.entitlements").exists());
    assert!(
        !temp
            .path(&format!("my-app/{catalog}/SplashImage.imageset"))
            .exists()
    );
    assert!(!temp.path(&format!("my-app/{res}/values-v31")).exists());
    assert!(
        !temp
            .path("my-app/android/app/google-services.json")
            .exists()
    );
    assert_eq!(
        png_size(&app, &format!("{res}/mipmap-hdpi/ic_launcher.png")),
        (72, 72)
    );
    assert!(
        !temp
            .read("my-app/ios/MyApp.xcodeproj/project.pbxproj")
            .contains("GoogleService")
    );
}

const APP_OWNED_CONFIG: &str = r##"{
  "name": "MyApp",
  "scheme": ["myapp"],
  "splash": {
    "backgroundColor": "#FFFFFF",
    "dark": { "backgroundColor": "#101010" }
  },
  "fonts": ["assets/fonts/Inter-Bold.otf"],
  "locales": { "ko": "assets/locales/ko.json" },
  "ios": {
    "teamId": "ABCDE12345",
    "scheme": ["signin${env.SIGN_IN_KEY}"],
    "infoPlist": {
      "NSCameraUsageDescription": "Takes photos.",
      "UIViewControllerBasedStatusBarAppearance": false
    },
    "packageManager": "cocoapods",
    "useFrameworks": "dynamic",
    "staticPods": ["NitroModules"],
    "podfileVariables": { "RNGoogleMobileAdsAsStaticFramework": true }
  },
  "android": {
    "mavenRepositories": ["https://maven.example.com/public/", "node_modules/library/libs"],
    "gradleProperties": { "reactNativeArchitectures": "arm64-v8a", "example.flag": "on" },
    "values": { "sign_in_key": "${env.SIGN_IN_KEY}" },
    "minify": true,
    "signing": {
      "storeFile": "STORE_FILE",
      "storePassword": "STORE_PASSWORD",
      "keyAlias": "KEY_ALIAS",
      "keyPassword": "KEY_PASSWORD"
    }
  }
}
"##;

const SIGN_IN: [(&str, &str); 2] = [("PATH", ""), ("SIGN_IN_KEY", "k123")];

/// An app with every setting of `APP_OWNED_CONFIG` and a full `native/`.
fn app_with_native_folder(temp: &Temp) -> PathBuf {
    let app = create_app(temp);
    install_dependencies(&app);
    temp.write("my-app/crosstive.json", APP_OWNED_CONFIG);
    temp.write("my-app/assets/fonts/Inter-Bold.otf", "font");
    temp.write(
        "my-app/assets/locales/ko.json",
        r#"{ "CFBundleDisplayName": "내 앱", "NSCameraUsageDescription": "사진을 \"찍어요\"." }"#,
    );
    temp.write("my-app/native/ios/AppHooks.swift", "class AppHooks {}\n");
    temp.write("my-app/native/ios/SignIn.swift", "enum SignIn {}\n");
    temp.write(
        "my-app/native/android/AndroidManifest.xml",
        "<manifest />\n",
    );
    temp.write("my-app/native/android/proguard-rules.pro", "# rules\n");
    temp.write(
        "my-app/native/android/res/values/flags.xml",
        "<resources />\n",
    );
    temp.write(
        "my-app/native/android/kotlin/AppHooks.kt",
        "class AppHooks : CrosstiveAppHooks()\n",
    );
    app
}

/// Installs a package whose `crosstive.fonts` lists `listed`.
fn install_font_package(app: &Path, name: &str, listed: &str) {
    let manifest = json!({ "name": name, "version": "1.0.0", "crosstive": { "fonts": [listed] } });
    install(
        app,
        name,
        "1.0.0",
        &[
            ("package.json", pretty(&manifest)),
            ("fonts/Icons.ttf", name.to_owned()),
        ],
    );
}

#[test]
fn build_adds_the_fonts_of_packages() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    install_font_package(&app, "some-icons", "fonts/Icons.ttf");
    let run = build_all(&app, &["--json"]);
    assert_eq!(run.code, 0, "{}", run.stdout);
    for copy in [
        "ios/MyApp/Icons.ttf",
        "android/app/src/main/assets/fonts/Icons.ttf",
        "web/fonts/Icons.ttf",
    ] {
        assert_eq!(temp.read(&format!("my-app/{copy}")), "some-icons");
    }
    assert!(
        temp.read("my-app/ios/MyApp/Info.plist")
            .contains("<string>Icons.ttf</string>")
    );
    assert!(
        temp.read("my-app/ios/MyApp.xcodeproj/project.pbxproj")
            .contains("Icons.ttf in Resources")
    );
    assert!(
        temp.read("my-app/web/index.html")
            .contains("font-family: \"Icons\"")
    );

    // Xcode and Gradle run this check before they compile.
    for platform in ["ios", "android", "web"] {
        let check = crosstive(&app, &["build", platform, "--check"]);
        assert_eq!(check.code, 0, "{}", check.stdout);
    }

    // The app's own file of that name is the one it gets.
    let config = temp.read("my-app/crosstive.json");
    let config = config.replacen('{', "{\n  \"fonts\": [\"assets/Icons.ttf\"],", 1);
    temp.write("my-app/crosstive.json", &config);
    temp.write("my-app/assets/Icons.ttf", "own");
    assert_eq!(build_all(&app, &[]).code, 0);
    assert_eq!(temp.read("my-app/web/fonts/Icons.ttf"), "own");
}

#[test]
fn build_adds_a_package_font_to_the_list_an_app_keeps_itself() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    install_font_package(&app, "some-icons", "fonts/Icons.ttf");
    let mut config: Value = serde_json::from_str(&temp.read("my-app/crosstive.json")).unwrap();
    config["ios"]["infoPlist"]["UIAppFonts"] = json!(["Mine.ttf"]);
    temp.write("my-app/crosstive.json", &pretty(&config));
    assert_eq!(build_all(&app, &[]).code, 0);
    let plist = temp.read("my-app/ios/MyApp/Info.plist");
    for font in ["Mine.ttf", "Icons.ttf"] {
        assert!(
            plist.contains(&format!("<string>{font}</string>")),
            "{plist}"
        );
    }
}

#[test]
fn build_names_a_package_whose_font_is_missing() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    install_font_package(&app, "some-icons", "fonts/Other.ttf");
    let run = build_all(&app, &["--json"]);
    assert_eq!((run.code, run.error_code().as_str()), (1, "MODULE_INVALID"));
    assert!(run.stdout.contains("some-icons"), "{}", run.stdout);
}

#[test]
fn build_builds_the_native_folder_and_new_settings_in() {
    let temp = Temp::new();
    let app = app_with_native_folder(&temp);
    let run = build_all_with(&app, &["--json"], &SIGN_IN[1..]);
    assert_eq!(run.code, 0, "{}", run.stdout);
    for (name, path) in [
        ("owned-Podfile", "ios/Podfile"),
        ("owned-Info.plist", "ios/MyApp/Info.plist"),
        (
            "owned-LaunchScreen.storyboard",
            "ios/MyApp/LaunchScreen.storyboard",
        ),
        (
            "owned-project.pbxproj",
            "ios/MyApp.xcodeproj/project.pbxproj",
        ),
        ("owned-app-build.gradle", "android/app/build.gradle"),
        ("owned-build.gradle", "android/build.gradle"),
        (
            "owned-MainActivity.kt",
            "android/app/src/main/java/com/example/myapp/MainActivity.kt",
        ),
        ("owned-index.html", "web/index.html"),
    ] {
        golden(
            &format!("native/{name}"),
            &temp.read(&format!("my-app/{path}")),
        );
    }

    assert!(
        temp.read("my-app/ios/MyApp/CrosstiveAppHooks.swift")
            .contains("CrosstiveAppHooks = AppHooks()")
    );
    assert!(
        temp.read("my-app/android/app/src/main/java/com/example/myapp/CrosstiveAppHooks.kt")
            .contains("CrosstiveAppHooks = AppHooks()")
    );
    assert_eq!(
        temp.read("my-app/ios/MyApp/ko.lproj/InfoPlist.strings"),
        "\"CFBundleDisplayName\" = \"내 앱\";\n\"NSCameraUsageDescription\" = \"사진을 \\\"찍어요\\\".\";\n"
    );
    assert_eq!(temp.read("my-app/ios/MyApp/en.lproj/InfoPlist.strings"), "");
    let res = "my-app/android/app/src/main/res";
    assert!(
        temp.read(&format!("{res}/values-b+ko/strings.xml"))
            .contains(">내 앱<")
    );
    assert!(
        temp.read(&format!("{res}/values-night/splash.xml"))
            .contains("#101010")
    );
    let properties = temp.read("my-app/android/gradle.properties");
    assert!(properties.contains("\nreactNativeArchitectures=arm64-v8a\n"));
    assert!(properties.ends_with("\nexample.flag=on\n"));
    for copy in [
        "ios/MyApp/Inter-Bold.otf",
        "android/app/src/main/assets/fonts/Inter-Bold.otf",
        "web/fonts/Inter-Bold.otf",
    ] {
        assert_eq!(temp.read(&format!("my-app/{copy}")), "font");
    }
    for platform in ["ios", "android", "web"] {
        for file in temp.files(&format!("my-app/{platform}")) {
            let path = temp.path(&format!("my-app/{platform}")).join(&file);
            if let Ok(text) = fs::read_to_string(path) {
                for token in [
                    "__SPLASH",
                    "__ANDROID_",
                    "__IOS_",
                    "__WEB_",
                    "__STATIC_",
                    "__STORE_",
                ] {
                    assert!(!text.contains(token), "{file} holds {token}");
                }
            }
        }
    }

    let again = build_all_with(&app, &[], &SIGN_IN[1..]);
    assert_eq!(
        again.stdout,
        "android/: up to date.\nios/: up to date.\nweb/: up to date.\n"
    );
    // A missing variable is found before anything is written, and by `doctor`.
    let unset = build_all(&app, &["--json"]);
    assert_eq!(unset.error_code(), "CONFIG_INVALID");
    assert!(unset.stdout.contains("SIGN_IN_KEY"), "{}", unset.stdout);
    let doctor = crosstive(&app, &["doctor", "--json"]);
    finding(&doctor.data(), "config/invalid");
}

#[test]
fn build_keeps_what_pod_install_added() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    let project = "my-app/ios/MyApp.xcodeproj/project.pbxproj";
    assert_eq!(build_all(&app, &[]).code, 0);
    let installed = format!("{}// added by a tool\n", temp.read(project));
    temp.write(project, &installed);
    assert_eq!(build_all(&app, &["--check"]).code, 0);

    // A setting that changes the project replaces it.
    temp.write(
        "my-app/crosstive.json",
        "{ \"name\": \"MyApp\", \"ios\": { \"teamId\": \"ABCDE12345\" } }\n",
    );
    assert_eq!(build_all(&app, &["--check"]).code, 1);
    assert_eq!(build_all(&app, &[]).code, 0);
    let project = temp.read(project);
    assert!(
        project.contains("DEVELOPMENT_TEAM = ABCDE12345;") && !project.contains("added by a tool")
    );
}

#[test]
fn build_replaces_an_older_project_beside_a_newer_record() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    let project = "my-app/ios/MyApp.xcodeproj/project.pbxproj";
    let privacy = "my-app/ios/MyApp/PrivacyInfo.xcprivacy";
    assert_eq!(build_all(&app, &[]).code, 0);
    let old = temp.read(project);
    temp.write(
        "my-app/crosstive.json",
        "{ \"name\": \"MyApp\", \"version\": \"9.9.9\" }\n",
    );
    assert_eq!(build_all(&app, &[]).code, 0);
    let new = temp.read(project);
    // What Git brings to an app that leaves `ios/` out of it: all but the project.
    temp.write(project, &old);
    let run = build_all(&app, &["--check"]);
    assert_eq!(run.code, 1);
    assert!(
        run.stdout.contains("project.pbxproj: out of date"),
        "{}",
        run.stdout
    );
    let data = crosstive(&app, &["doctor", "--json"]).data();
    finding(&data, "native/config-drift");
    assert_eq!(build_all(&app, &[]).code, 0);
    assert_eq!(temp.read(project), new);

    // A project from before the mark is replaced once, with its privacy file.
    let unmarked: String = new
        .split_inclusive('\n')
        .filter(|line| !line.contains("CrosstiveProject"))
        .collect();
    assert_ne!(unmarked, new);
    let manifest = temp.read(privacy);
    temp.write(project, &unmarked);
    temp.write(privacy, "older\n");
    assert_eq!(build_all(&app, &[]).code, 0);
    assert_eq!(temp.read(project), new);
    assert_eq!(temp.read(privacy), manifest);
    assert_eq!(build_all(&app, &["--check"]).code, 0);
}

#[test]
fn build_refuses_a_native_file_nothing_reads() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    for (path, part) in [
        ("native/ios/Info.plist", "only `.swift` files"),
        ("native/ios/AppDelegate.swift", "a file with that name"),
        ("native/android/java/A.java", "only `AndroidManifest.xml`"),
    ] {
        temp.write(&format!("my-app/{path}"), "x\n");
        let run = build_all(&app, &["--json"]);
        assert_eq!(run.error_code(), "CONFIG_INVALID", "{path}");
        assert!(run.stdout.contains(part), "{}", run.stdout);
        let data = crosstive(&app, &["doctor", "--json"]).data();
        let file = finding(&data, "config/invalid")["file"].clone();
        assert!(path.starts_with(file.as_str().unwrap()), "{file}");
        fs::remove_dir_all(temp.path("my-app/native")).unwrap();
    }
    for (config, part) in [
        (
            r#"{ "name": "MyApp", "ios": { "infoPlist": { "CFBundleDisplayName": "x" } } }"#,
            "cannot be replaced",
        ),
        (
            r#"{ "name": "MyApp", "ios": { "infoPlist": { "UIApplicationSceneManifest": {} } } }"#,
            "cannot be replaced",
        ),
        (
            r#"{ "name": "MyApp", "ios": { "scheme": ["a"], "infoPlist": { "CFBundleURLTypes": [] } } }"#,
            "keep one",
        ),
        (
            r#"{ "name": "MyApp", "locales": { "ko": "package.json" } }"#,
            "not a JSON object of texts",
        ),
    ] {
        temp.write("my-app/crosstive.json", config);
        let run = build_all(&app, &["--json"]);
        assert_eq!(run.error_code(), "CONFIG_INVALID", "{config}");
        assert!(run.stdout.contains(part), "{}", run.stdout);
    }
}

#[test]
fn build_reports_a_missing_or_unusable_image() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    temp.write(
        "my-app/crosstive.json",
        "{ \"name\": \"MyApp\", \"icon\": \"icon.png\" }\n",
    );
    let missing = build_all(&app, &["--json"]);
    assert_eq!(missing.error_code(), "CONFIG_INVALID");
    assert!(
        missing
            .stdout
            .contains("`icon` names icon.png, which does not exist.")
    );

    write_png(&app, "icon.png", 1024, 512);
    let oblong = build_all(&app, &["--json"]);
    assert_eq!(oblong.error_code(), "CONFIG_INVALID");
    assert!(
        oblong
            .stdout
            .contains("square PNG at least 1024 pixels wide. Got 1024×512.")
    );
    // Nothing was written.
    assert!(
        !temp
            .path("my-app/ios/MyApp/Images.xcassets/AppIcon.appiconset/AppIcon.png")
            .exists()
    );
}

#[test]
fn build_renames_the_ios_project_with_the_app() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    temp.write("my-app/crosstive.json", "{ \"name\": \"Renamed\" }\n");
    let run = build(&app, "ios", &["--json"]);
    assert_eq!(run.code, 0, "{}", run.stdout);
    assert_eq!(run.data()["platform"], "ios");
    assert!(
        temp.path("my-app/ios/Renamed.xcodeproj/project.pbxproj")
            .is_file()
    );
    assert!(!temp.path("my-app/ios/MyApp.xcodeproj").exists());
    assert!(!temp.path("my-app/ios/MyApp").exists());
    // Android was not asked for: it still names the old app.
    let android = build(&app, "android", &["--check", "--json"]);
    assert_eq!(android.code, 1);
    assert!(
        temp.read("my-app/android/settings.gradle")
            .contains("'MyApp'")
    );
}

#[test]
fn build_renames_a_project_whose_name_changed_only_in_case() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    // What Xcode and CocoaPods leave beside the project.
    temp.write("my-app/ios/MyApp.xcodeproj/xcuserdata/state", "");
    temp.write("my-app/ios/MyApp.xcworkspace/contents.xcworkspacedata", "");
    let before = temp.files("my-app/ios").len() - 2;
    temp.write("my-app/crosstive.json", "{ \"name\": \"Myapp\" }\n");
    let run = build(&app, "ios", &["--json"]);
    assert_eq!(run.code, 0, "{}", run.stdout);
    let files = temp.files("my-app/ios");
    assert_eq!(files.len(), before, "{files:?}");
    assert!(files.contains(&"Myapp/Info.plist".to_owned()), "{files:?}");
    assert!(
        files.iter().all(|file| !file.contains("MyApp")),
        "{files:?}"
    );
    let run = build(&app, "ios", &["--check"]);
    assert_eq!(run.code, 0, "{}", run.stdout);
}

#[test]
fn build_leaves_files_outside_its_directory_alone() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    temp.write(
        "my-app/ios/.crosstive-native.json",
        "{ \"files\": [\"../App.tsx\"] }\n",
    );
    let run = build(&app, "ios", &[]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(app.join("App.tsx").is_file());
}

#[test]
fn build_escapes_names_the_platforms_read_as_syntax() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    temp.write(
        "my-app/crosstive.json",
        "{ \"name\": \"Shop\", \"displayName\": \"@Tom's\", \"android\": { \"package\": \"in.shop.app\" }, \"ios\": { \"files\": [\"PrivacyInfo.xcprivacy\"] } }\n",
    );
    temp.write("my-app/PrivacyInfo.xcprivacy", "<plist/>\n");
    let run = build_all(&app, &[]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(
        temp.read("my-app/android/app/src/main/res/values/strings.xml")
            .contains("\\@Tom\\'s<")
    );
    let activity = temp.read("my-app/android/app/src/main/java/in/shop/app/MainActivity.kt");
    assert!(
        activity.starts_with("package `in`.shop.app\n"),
        "{activity}"
    );
    // Replaced, and still bundled once.
    assert_eq!(
        temp.read("my-app/ios/Shop/PrivacyInfo.xcprivacy"),
        "<plist/>\n"
    );
    let project = temp.read("my-app/ios/Shop.xcodeproj/project.pbxproj");
    assert_eq!(
        project
            .matches("isa = PBXBuildFile; fileRef = 13B07FB81A68108700A75B9A")
            .count(),
        1
    );
    assert_eq!(
        project.matches("path = Shop/PrivacyInfo.xcprivacy").count(),
        1
    );
}

#[test]
fn build_renders_apple_tv_only_on_react_native_tvos() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    let refused = build(&app, "tvos", &["--json"]);
    assert_eq!(refused.code, 1, "{}", refused.stdout);
    assert!(refused.stdout.contains("react-native-tvos"));
    assert!(!temp.path("my-app/tvos").exists());

    let manifest_path = app.join("package.json");
    let mut manifest: Value =
        serde_json::from_str(&fs::read_to_string(&manifest_path).unwrap()).unwrap();
    manifest["dependencies"]["react-native"] = "npm:react-native-tvos@0.88.1-0".into();
    fs::write(&manifest_path, pretty(&manifest)).unwrap();
    let config_path = app.join("crosstive.json");
    let mut config: Value =
        serde_json::from_str(&fs::read_to_string(&config_path).unwrap()).unwrap();
    config["ios"]["entitlements"] = serde_json::json!({
        "aps-environment": "development",
        "com.apple.developer.healthkit": true,
        "com.apple.developer.nfc.readersession.formats": ["TAG"],
        "com.apple.developer.in-app-payments": ["merchant.com.example"],
    });
    fs::write(&config_path, pretty(&config)).unwrap();
    let run = build(&app, "tvos", &["--json"]);
    assert_eq!(run.code, 0, "{}", run.stdout);
    assert_eq!(run.data()["platform"], "tvos");
    // Apple TV has no health data, NFC, or Apple Pay, and refuses an app that asks for them.
    let entitlements = temp.read("my-app/tvos/MyApp/MyApp.entitlements");
    assert!(entitlements.contains("aps-environment"));
    assert!(!entitlements.contains("com.apple.developer"));
    // The iOS project, retargeted at Apple TV.
    let project = temp.read("my-app/tvos/MyApp.xcodeproj/project.pbxproj");
    assert!(project.contains("SDKROOT = appletvos;"));
    assert!(project.contains("TARGETED_DEVICE_FAMILY = 3;"));
    assert!(project.contains("TVOS_DEPLOYMENT_TARGET = 15.1;"));
    assert!(!project.contains("iphoneos"));
    assert!(temp.read("my-app/tvos/Podfile").contains("platform :tvos,"));
    assert!(
        temp.read("my-app/tvos/MyApp/LaunchScreen.storyboard")
            .contains("targetRuntime=\"AppleTV\"")
    );
    // iOS is unchanged.
    assert!(
        temp.read("my-app/ios/MyApp.xcodeproj/project.pbxproj")
            .contains("SDKROOT = iphoneos;")
    );
}

#[test]
fn build_drops_the_autolinking_cache_of_a_changed_android_project() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    let cache = "my-app/android/build/generated/autolinking/autolinking.json";
    temp.write(cache, "{}\n");

    // Nothing changed: the cache still describes the project.
    assert_eq!(build_all(&app, &["--json"]).code, 0);
    assert!(temp.path(cache).is_file());

    temp.write(
        "my-app/crosstive.json",
        "{ \"name\": \"MyApp\", \"android\": { \"package\": \"com.example.renamed\" } }\n",
    );
    assert_eq!(build_all(&app, &["--json"]).code, 0);
    assert!(
        !temp
            .path("my-app/android/build/generated/autolinking")
            .exists()
    );
}

#[test]
fn build_adds_what_the_installed_modules_require() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    install_module(&app, "host", "0.0.0");
    let before = temp.read("my-app/ios/MyApp/Info.plist");

    // The app has not said what iOS should show for the camera.
    let run = build(&app, "ios", &["--json"]);
    assert_eq!(run.code, 1);
    assert_eq!(run.error_code(), "IOS_INFO_PLIST_KEY_MISSING");
    assert!(
        run.envelope()["error"]["message"]
            .as_str()
            .unwrap()
            .contains("NSCameraUsageDescription")
    );
    assert_eq!(temp.read("my-app/ios/MyApp/Info.plist"), before);
    assert!(
        !temp
            .read("my-app/android/app/src/main/AndroidManifest.xml")
            .contains("CAMERA")
    );
    // Android does not wait for text only iOS shows.
    let android = build(&app, "android", &["--json"]);
    assert_eq!(android.code, 0, "{}", android.stdout);
    assert!(
        temp.read("my-app/android/app/src/main/AndroidManifest.xml")
            .contains("CAMERA")
    );

    let other = Temp::new();
    let app = app_with_module(&other);
    let run = build_all(&app, &["--json"]);
    assert_eq!(run.code, 0, "{}", run.stdout);
    assert_eq!(run.data()["modules"], json!(["@crosstive/host"]));
    golden(
        "native/Info.plist",
        &fs::read_to_string(app.join("ios/MyApp/Info.plist")).unwrap(),
    );
    golden(
        "native/AndroidManifest.xml",
        &fs::read_to_string(app.join("android/app/src/main/AndroidManifest.xml")).unwrap(),
    );
}

#[test]
fn build_adds_what_a_module_sdk_needs() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    install_module(&app, "host", "0.0.0");
    temp.write(
        "my-app/node_modules/@crosstive/host/crosstive-module.json",
        r#"{ "status": "implemented", "ios": { "urlSchemes": ["sdk${SdkKey}"], "queriedSchemes": ["sdk-app"] }, "android": { "values": ["sdkKey"], "mavenRepositories": ["https://sdk.example.com/maven", "https://app.example.com/maven"] } }"#,
    );
    let config = |android: &str| {
        format!(
            r#"{{ "name": "MyApp", "scheme": ["myapp"], "ios": {{ "infoPlist": {{ "NSCameraUsageDescription": "Scans.", "SdkKey": "a1", "LSApplicationQueriesSchemes": ["other", "sdk-app"] }} }}, "android": {{ {android} }} }}"#
        )
    };

    temp.write("my-app/crosstive.json", &config(""));
    let run = build(&app, "android", &["--json"]);
    assert_eq!(run.error_code(), "ANDROID_VALUE_MISSING");
    let envelope = run.envelope();
    let message = envelope["error"]["message"].as_str().unwrap();
    assert!(
        message.contains("`sdkKey` (needed by @crosstive/host)"),
        "{message}"
    );
    let data = crosstive(&app, &["doctor", "--json"]).data();
    let value = finding(&data, "modules/android-value-missing");
    assert_eq!(value["file"], "crosstive.json");
    assert_eq!(
        value["message"],
        "@crosstive/host needs the value `sdkKey`."
    );

    temp.write(
        "my-app/crosstive.json",
        &config(
            r#""values": { "sdkKey": "a1" }, "mavenRepositories": ["https://app.example.com/maven"]"#,
        ),
    );
    let run = build_all(&app, &["--json"]);
    assert_eq!(run.code, 0, "{}", run.stdout);
    let plist = temp.read("my-app/ios/MyApp/Info.plist");
    for text in ["<string>myapp</string>", "<string>sdka1</string>"] {
        assert!(plist.contains(text), "{plist}");
    }
    assert_eq!(plist.matches("<string>sdk-app</string>").count(), 1);
    assert!(plist.contains("<string>other</string>"));
    // The app's repositories come first, and one both name is written once.
    let gradle = temp.read("my-app/android/build.gradle");
    let app_at = gradle.find("https://app.example.com/maven").unwrap();
    assert!(app_at < gradle.find("https://sdk.example.com/maven").unwrap());
    assert_eq!(gradle.matches("https://app.example.com/maven").count(), 1);
    let data = crosstive(&app, &["doctor", "--json"]).data();
    assert!(!finding_ids(&data).contains(&"modules/android-value-missing"));
}

/// The code and message of the error an iOS build of `app` stops on.
fn build_error(app: &Path) -> (String, String) {
    let run = build(app, "ios", &["--json"]);
    assert_eq!(run.code, 1, "{}", run.stdout);
    let message = run.envelope()["error"]["message"]
        .as_str()
        .unwrap()
        .to_owned();
    (run.error_code(), message)
}

#[test]
fn build_refuses_a_module_declaration_that_breaks_its_rules() {
    let temp = Temp::new();
    let app = app_with_module(&temp);
    let before = temp.read("my-app/android/build.gradle");
    let declare = |needs: &str| {
        temp.write(
            "my-app/node_modules/@crosstive/host/crosstive-module.json",
            &format!(r#"{{ "status": "implemented", {needs} }}"#),
        );
    };
    for (needs, named) in [
        // Text that would end the Groovy string, or run code in it.
        (
            r#""android": { "mavenRepositories": ["https://a.example/\"); evil(\""] }"#,
            "`android.mavenRepositories`",
        ),
        (
            r#""android": { "mavenRepositories": ["https://a.example/${System.exit(1)}"] }"#,
            "`android.mavenRepositories`",
        ),
        (
            r#""android": { "mavenRepositories": ["http://a.example/maven"] }"#,
            "`android.mavenRepositories`",
        ),
        (
            r#""ios": { "infoPlist": { "Flag": null } }"#,
            "`ios.infoPlist.Flag` in crosstive-module.json must not be `null`",
        ),
        (
            r#""ios": { "infoPlist": { "Flags": { "inner": [true, null] } } }"#,
            "`ios.infoPlist.Flags` in crosstive-module.json must not be `null`",
        ),
        (
            r#""ios": { "infoPlist": { "a key": true } }"#,
            "`ios.infoPlist` key `a key`",
        ),
        (r#""ios": { "urlSchemes": ["sdk${Key"] }"#, "`sdk${Key`"),
        (r#""ios": { "urlSchemes": ["sdk app"] }"#, "`sdk app`"),
    ] {
        declare(needs);
        for platform in ["ios", "android"] {
            let run = build(&app, platform, &["--json"]);
            assert_eq!(run.code, 1, "{needs}: {}", run.stdout);
            assert_eq!(run.error_code(), "MODULE_INVALID", "{needs}");
            let envelope = run.envelope();
            let message = envelope["error"]["message"].as_str().unwrap();
            assert!(message.contains(named), "{needs}: {message}");
        }
    }
    assert_eq!(temp.read("my-app/android/build.gradle"), before);

    // A build setting and a key of Info.plist may stand in a scheme.
    declare(r#""ios": { "urlSchemes": ["sdk.$(PRODUCT_BUNDLE_IDENTIFIER)", "sdk${Sdk-Key.1}"] }"#);
    let (code, message) = build_error(&app);
    assert_eq!(code, "IOS_INFO_PLIST_KEY_MISSING");
    assert!(
        message.contains("Set `Sdk-Key.1` under `ios.infoPlist`")
            && message.contains("@crosstive/host")
            && message.contains("`sdk${Sdk-Key.1}`"),
        "{message}"
    );
}

#[test]
fn build_adds_the_app_extension_of_a_module() {
    let temp = Temp::new();
    let app = app_with_module(&temp);
    let host = "my-app/node_modules/@crosstive/host";
    let declare = |extension: &str| {
        temp.write(
            &format!("{host}/crosstive-module.json"),
            &format!(
                r#"{{ "status": "implemented", "ios": {{ "extension": {{ {extension}, "infoPlist": {{ "NSExtension": {{ "NSExtensionPointIdentifier": "com.apple.share-services" }} }} }} }} }}"#
            ),
        );
    };
    let configure = |more: &str| {
        temp.write(
            "my-app/crosstive.json",
            &format!(
                r#"{{ "name": "MyApp", "version": "2.1.0", {more} "ios": {{ "bundleIdentifier": "com.example.my-app", "buildNumber": "7", "infoPlist": {{ "NSCameraUsageDescription": "Scans." }}, "entitlements": {{ "com.apple.security.application-groups": ["group.own"] }} }} }}"#
            ),
        );
    };
    configure(r#""shareReceiver": { "types": ["image", "link"], "maxFiles": 3 },"#);

    // The module names a file it does not have.
    let sources = r#""name": "Share", "sources": ["ios-extension/Share.swift"]"#;
    declare(sources);
    let (code, message) = build_error(&app);
    assert_eq!(code, "MODULE_INVALID");
    assert!(message.contains("ios-extension/Share.swift"), "{message}");
    temp.write(
        &format!("{host}/ios-extension/Share.swift"),
        "import UIKit\n",
    );

    for manager in ["swiftpm", "cocoapods"] {
        let mut config: Value = serde_json::from_str(&temp.read("my-app/crosstive.json")).unwrap();
        config["ios"]["packageManager"] = manager.into();
        temp.write("my-app/crosstive.json", &pretty(&config));
        let run = build(&app, "ios", &["--json"]);
        assert_eq!(run.code, 0, "{}", run.stdout);
        let project = temp.read("my-app/ios/MyApp.xcodeproj/project.pbxproj");
        for text in [
            "productType = \"com.apple.product-type.app-extension\";",
            "PRODUCT_BUNDLE_IDENTIFIER = \"com.example.my-app.share\";",
            "CODE_SIGN_ENTITLEMENTS = MyAppShare/MyAppShare.entitlements;",
            "/* MyAppShare.appex in Embed Foundation Extensions */,",
            "/* Share.swift in Sources */,",
        ] {
            assert!(project.contains(text), "{manager}: {text}");
        }
        assert_whole_objects(&project);
        // The app and its extension are released together.
        assert_eq!(project.matches("MARKETING_VERSION = 2.1.0;").count(), 4);
        assert_eq!(project.matches("CURRENT_PROJECT_VERSION = 7;").count(), 4);
        assert_eq!(build(&app, "ios", &["--check", "--json"]).code, 0);
    }
    assert_eq!(
        temp.read("my-app/ios/MyAppShare/Share.swift"),
        "import UIKit\n"
    );
    golden(
        "native/extension-Info.plist",
        &temp.read("my-app/ios/MyAppShare/Info.plist"),
    );
    let own = temp.read("my-app/ios/MyApp/MyApp.entitlements");
    assert!(own.contains("<string>group.own</string>"));
    assert!(own.contains("<string>group.com.example.my-app</string>"));
    let shared = temp.read("my-app/ios/MyAppShare/MyAppShare.entitlements");
    assert!(!shared.contains("group.own"));
    assert!(shared.contains("<string>group.com.example.my-app</string>"));
    let plist = temp.read("my-app/ios/MyApp/Info.plist");
    assert!(plist.contains("<string>crosstive.com.example.my-app</string>"));
    // Only the ShareReceiver module puts an Android app in the share sheet.
    assert_eq!(build(&app, "android", &["--json"]).code, 0);
    let manifest = "my-app/android/app/src/main/AndroidManifest.xml";
    assert!(!temp.read(manifest).contains("action.SEND"));

    // Without the extension nothing of it stays.
    temp.write(
        &format!("{host}/crosstive-module.json"),
        r#"{ "status": "implemented" }"#,
    );
    assert_eq!(build(&app, "ios", &["--json"]).code, 0);
    assert!(!temp.path("my-app/ios/MyAppShare/Info.plist").exists());
    let project = temp.read("my-app/ios/MyApp.xcodeproj/project.pbxproj");
    assert!(!project.contains("MyAppShare"));

    for (extension, problem) in [
        (
            r#""name": "My Share", "sources": []"#,
            "`ios.extension.name`",
        ),
        (
            r#""name": "Share", "sources": ["../Share.swift"]"#,
            "`ios.extension.sources`",
        ),
    ] {
        declare(extension);
        let (code, message) = build_error(&app);
        assert_eq!(code, "MODULE_INVALID");
        assert!(message.contains(problem), "{message}");
    }
    declare(sources);
    configure(r#""shareReceiver": { "maxFiles": 0 },"#);
    assert_eq!(build_error(&app).0, "CONFIG_INVALID");
}

#[test]
fn build_puts_an_android_app_in_the_share_sheet() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    let module = "modules/share-receiver";
    let read = |file: &str| fs::read_to_string(repository().join(module).join(file)).unwrap();
    install(
        &app,
        "@crosstive/share-receiver",
        "0.0.0",
        &[
            ("spec.ir.json", read("spec.ir.json")),
            (
                "crosstive-module.json",
                r#"{ "status": "implemented" }"#.into(),
            ),
        ],
    );
    let manifest = |receiver: &str| {
        temp.write(
            "my-app/crosstive.json",
            &format!(r#"{{ "name": "MyApp"{receiver} }}"#),
        );
        let run = build(&app, "android", &["--json"]);
        assert_eq!(run.code, 0, "{}", run.stdout);
        temp.read("my-app/android/app/src/main/AndroidManifest.xml")
    };
    let all = manifest("");
    for text in ["action.SEND\"", "action.SEND_MULTIPLE\"", "\"*/*\""] {
        assert!(all.contains(text), "{all}");
    }
    let one = manifest(r#", "shareReceiver": { "types": ["link", "text"], "maxFiles": 1 }"#);
    assert!(!one.contains("SEND_MULTIPLE") && !one.contains("image/*"));
    assert_eq!(one.matches("\"text/plain\"").count(), 1, "{one}");
}

#[test]
fn build_checks_what_modules_add_to_info_plist() {
    let temp = Temp::new();
    let app = app_with_module(&temp);
    install_module(&app, "swatch", "0.0.0");
    let declare = |module: &str, ios: &str| {
        temp.write(
            &format!("my-app/node_modules/@crosstive/{module}/crosstive-module.json"),
            &format!(r#"{{ "status": "implemented", "ios": {ios} }}"#),
        );
    };
    let configure = |info_plist: &str| {
        temp.write(
            "my-app/crosstive.json",
            &format!(
                r#"{{ "name": "MyApp", "ios": {{ "infoPlist": {{ "NSCameraUsageDescription": "Scans."{info_plist} }} }} }}"#
            ),
        );
    };
    configure("");

    // A module replaces a template entry as the app would, and not a fixed one.
    declare(
        "host",
        r#"{ "infoPlist": { "NSAppTransportSecurity": { "NSAllowsArbitraryLoads": true }, "Sdk": 1 } }"#,
    );
    let run = build(&app, "ios", &["--json"]);
    assert_eq!(run.code, 0, "{}", run.stdout);
    let plist = temp.read("my-app/ios/MyApp/Info.plist");
    assert_eq!(
        plist.matches("<key>NSAppTransportSecurity</key>").count(),
        1
    );
    assert!(!plist.contains("NSAllowsLocalNetworking"), "{plist}");
    assert!(plist.contains("<key>Sdk</key>\n\t<integer>1</integer>"));
    assert_eq!(build(&app, "ios", &["--check", "--json"]).code, 0);
    for key in [
        "RCTNewArchEnabled",
        "CFBundleIdentifier",
        "UISupportedInterfaceOrientations",
    ] {
        declare(
            "host",
            &format!(r#"{{ "infoPlist": {{ "{key}": false }} }}"#),
        );
        let (code, message) = build_error(&app);
        assert_eq!(code, "MODULE_INVALID", "{key}");
        assert!(
            message.starts_with(&format!("@crosstive/host sets `{key}` in Info.plist")),
            "{message}"
        );
    }

    configure(r#", "RCTNewArchEnabled": false"#);
    let (code, message) = build_error(&app);
    assert_eq!(code, "CONFIG_INVALID");
    assert!(message.contains("`ios.infoPlist.RCTNewArchEnabled` is set by the app template"));
    configure("");

    // Two modules that disagree are both named; the app can change neither.
    declare("host", r#"{ "infoPlist": { "Sdk": 1, "Same": true } }"#);
    declare("swatch", r#"{ "infoPlist": { "Sdk": 2, "Same": true } }"#);
    let (code, message) = build_error(&app);
    assert_eq!(code, "MODULE_INVALID");
    assert!(
        message.contains("@crosstive/host sets `Sdk` in Info.plist to `1`")
            && message.contains("@crosstive/swatch sets it to `2`")
            && !message.contains("crosstive.json"),
        "{message}"
    );
    declare("swatch", r#"{ "infoPlist": { "Sdk": 1, "Same": true } }"#);
    configure(r#", "Sdk": 3"#);
    let (code, message) = build_error(&app);
    assert_eq!(code, "CONFIG_INVALID");
    assert!(
        message.contains("is set by @crosstive/host to `1`; remove it from crosstive.json"),
        "{message}"
    );

    // Lists add up: the app's values first, then each module's, each once.
    declare(
        "host",
        r#"{ "infoPlist": { "UIBackgroundModes": ["fetch", "processing"] } }"#,
    );
    declare(
        "swatch",
        r#"{ "infoPlist": { "UIBackgroundModes": ["fetch", "audio"] } }"#,
    );
    configure(r#", "UIBackgroundModes": ["location", "fetch"]"#);
    assert_eq!(build(&app, "ios", &["--json"]).code, 0);
    let plist = temp.read("my-app/ios/MyApp/Info.plist");
    let modes = plist.split("<key>UIBackgroundModes</key>").nth(1).unwrap();
    let modes: Vec<&str> = modes
        .split("</array>")
        .next()
        .unwrap()
        .split("<string>")
        .skip(1)
        .map(|item| item.split('<').next().unwrap())
        .collect();
    assert_eq!(modes, ["location", "fetch", "processing", "audio"]);
    declare(
        "swatch",
        r#"{ "infoPlist": { "UIBackgroundModes": "audio" } }"#,
    );
    configure("");
    assert_eq!(build_error(&app).0, "MODULE_INVALID");

    // Schemes a module looks for are never dropped.
    declare("host", r#"{ "queriedSchemes": ["sdk-app"] }"#);
    declare("swatch", "{}");
    configure(r#", "LSApplicationQueriesSchemes": "other""#);
    let (code, message) = build_error(&app);
    assert_eq!(code, "CONFIG_INVALID");
    assert!(
        message.contains("`ios.infoPlist.LSApplicationQueriesSchemes` must be a list")
            && message.contains("@crosstive/host adds `sdk-app`"),
        "{message}"
    );
    configure("");
    declare(
        "swatch",
        r#"{ "infoPlist": { "LSApplicationQueriesSchemes": true } }"#,
    );
    let (code, message) = build_error(&app);
    assert_eq!(code, "MODULE_INVALID");
    assert!(
        message.contains("@crosstive/swatch sets `LSApplicationQueriesSchemes`")
            && message.contains("@crosstive/host adds `sdk-app`"),
        "{message}"
    );

    // A scheme is written only with every `${Key}` filled in, and as a scheme.
    declare("swatch", "{}");
    declare("host", r#"{ "urlSchemes": ["sdk${SdkKey}"] }"#);
    for (info_plist, code, named) in [
        ("", "IOS_INFO_PLIST_KEY_MISSING", "Set `SdkKey` under"),
        (
            r#", "SdkKey": 7"#,
            "IOS_INFO_PLIST_KEY_MISSING",
            "Set `SdkKey` under",
        ),
        (
            r#", "SdkKey": "a b""#,
            "CONFIG_INVALID",
            "`sdka b` from `sdk${SdkKey}` and `SdkKey`",
        ),
        (
            r#", "SdkKey": "$(A)${Other}""#,
            "CONFIG_INVALID",
            "`sdk$(A)${Other}`",
        ),
    ] {
        configure(info_plist);
        let (found, message) = build_error(&app);
        assert_eq!(found, code, "{message}");
        assert!(message.contains(named), "{message}");
    }
    configure(r#", "SdkKey": "A1.$(PRODUCT_BUNDLE_IDENTIFIER)""#);
    let run = build(&app, "ios", &["--json"]);
    assert_eq!(run.code, 0, "{}", run.stdout);
    let plist = temp.read("my-app/ios/MyApp/Info.plist");
    assert!(
        plist.contains("<string>sdkA1.$(PRODUCT_BUNDLE_IDENTIFIER)</string>"),
        "{plist}"
    );
}

#[test]
fn build_starts_modules_with_the_app_and_writes_build_ids() {
    let temp = Temp::new();
    let app = app_with_module(&temp);
    let declaration = "my-app/node_modules/@crosstive/host/crosstive-module.json";
    let files = [
        "my-app/ios/MyApp/CrosstiveModules.h",
        "my-app/ios/MyApp/AppDelegate.swift",
        "my-app/android/app/src/main/AndroidManifest.xml",
        "my-app/android/app/build.gradle",
    ];
    let run = build_all(&app, &["--json"]);
    assert_eq!(run.code, 0, "{}", run.stdout);
    // A module that does not ask for either changes nothing.
    for text in files.map(|file| temp.read(file)) {
        assert!(!text.contains("cts_host_launch"), "{text}");
        assert!(!text.contains("crosstive.startsAtLaunch"), "{text}");
        assert!(!text.contains("BuildIds"), "{text}");
    }

    temp.write(
        declaration,
        r#"{ "startsAtLaunch": true, "android": { "buildIds": ["com.sdk.build_id"] } }"#,
    );
    let run = build_all(&app, &["--json"]);
    assert_eq!(run.code, 0, "{}", run.stdout);
    let [header, delegate, manifest, gradle] = files.map(|file| temp.read(file));
    assert!(header.contains("void cts_host_launch(void);"), "{header}");
    // Before the app's own hooks, which run before React starts.
    let launch = delegate.find("    cts_host_launch()\n").expect("the call");
    assert!(launch < delegate.find("didFinishLaunching(application").unwrap());
    assert!(
        manifest.contains(
            "<meta-data android:name=\"io.github.hyodotdev.crosstive.startsAtLaunch\" android:value=\"io.github.hyodotdev.crosstive.host.HostBridge\" />"
        ),
        "{manifest}"
    );
    assert!(
        gradle.contains("names = [\"com.sdk.build_id\"]"),
        "{gradle}"
    );

    temp.write(
        declaration,
        r#"{ "android": { "buildIds": ["id\"] + [\""] } }"#,
    );
    let run = build(&app, "android", &["--json"]);
    assert_eq!(run.error_code(), "MODULE_INVALID");
}

#[test]
fn build_clean_needs_yes() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    temp.write("my-app/ios/Pods/stale.txt", "old");
    let run = build(&app, "ios", &["--clean", "--json"]);
    assert_eq!(run.code, 3);
    assert_eq!(run.error_code(), "CONFIRMATION_REQUIRED");
    assert!(temp.path("my-app/ios/Pods/stale.txt").is_file());

    let run = build(&app, "ios", &["--clean", "--yes"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(!temp.path("my-app/ios/Pods").exists());
    assert!(temp.path("my-app/ios/Podfile").is_file());

    let run = build(&app, "ios", &["--clean", "--check", "--yes", "--json"]);
    assert_eq!(run.code, 2);
}

#[test]
fn build_refuses_a_native_directory_it_did_not_create() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    fs::remove_file(app.join("android/.crosstive-native.json")).unwrap();
    let before = temp.files("my-app/android");
    let run = build_all(&app, &["--json"]);
    assert_eq!(run.code, 1);
    assert_eq!(run.error_code(), "NATIVE_DIR_NOT_MANAGED");
    assert_eq!(temp.files("my-app/android"), before);

    let run = build(&app, "android", &["--clean", "--yes"]);
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(app.join("android/.crosstive-native.json").is_file());
}

#[test]
fn build_reports_a_missing_or_invalid_config() {
    let temp = Temp::new();
    temp.write("package.json", "{}");
    let run = build(&temp.0, "android", &["--json"]);
    assert_eq!(
        (run.code, run.error_code().as_str()),
        (1, "CONFIG_NOT_FOUND")
    );

    temp.write(
        "crosstive.json",
        "{\n  \"name\": \"App\",\n  \"plugins\": []\n}\n",
    );
    let run = build(&temp.0, "android", &["--json"]);
    assert_eq!((run.code, run.error_code().as_str()), (1, "CONFIG_INVALID"));
    let message = run.envelope()["error"]["message"]
        .as_str()
        .unwrap()
        .to_owned();
    assert!(
        message.contains("crosstive.json:3: unknown field `plugins`"),
        "{message}"
    );

    let app = create_app(&temp);
    let run = build_all(&app, &["--json"]);
    assert_eq!(
        (run.code, run.error_code().as_str()),
        (1, "DEPENDENCIES_NOT_INSTALLED")
    );
}

// add

#[test]
fn add_moves_the_other_crosstive_packages_too() {
    let temp = Temp::new();
    let app = create_app(&temp);
    assert_eq!(crosstive(&app, &["add", "kv", "device"]).code, 0);
    let text = temp
        .read("my-app/package.json")
        .replace(r#""@crosstive/kv": "0.0.0""#, r#""@crosstive/kv": "0.1.0""#)
        .replace(
            r#""@crosstive/router": "0.0.0""#,
            r#""@crosstive/router": "^0.0.1""#,
        )
        .replace(
            r#""@crosstive/device": "0.0.0""#,
            r#""@crosstive/device": "file:../device""#,
        );
    temp.write("my-app/package.json", &text);

    let data = crosstive(&app, &["add", "router", "--json"]).data();
    assert_eq!(
        data["changes"],
        json!([
            { "package": "@crosstive/kv", "from": "0.1.0", "to": "0.0.0" },
            { "package": "@crosstive/router", "from": "^0.0.1", "to": "0.0.0" },
        ])
    );
    assert!(temp.read("my-app/package.json").contains("file:../device"));
}

#[test]
fn add_ui_brings_the_module_it_needs() {
    let temp = Temp::new();
    let app = create_app(&temp);
    let data = crosstive(&app, &["add", "ui", "--json"]).data();
    assert_eq!(
        data["changes"],
        json!([
            { "package": "@crosstive/haptics", "from": null, "to": "0.0.0" },
            { "package": "@crosstive/ui", "from": null, "to": "0.0.0" },
        ])
    );

    // One that a monorepo links stays linked.
    temp.write(
        "linked/package.json",
        r#"{ "dependencies": { "crosstive": "0.0.0", "@crosstive/haptics": "workspace:*" } }"#,
    );
    crosstive(&temp.0.join("linked"), &["add", "ui", "--json"]).data();
    assert!(temp.read("linked/package.json").contains("workspace:*"));
}

#[test]
fn add_brings_the_native_libraries_that_the_app_lacks() {
    let temp = Temp::new();
    let app = temp.0.join("old-app");
    temp.write(
        "old-app/package.json",
        r#"{ "dependencies": { "crosstive": "0.0.0", "react-native-screens": "4.20.0" } }"#,
    );
    let data = crosstive(&app, &["add", "ui", "router", "--json"]).data();
    let added: Vec<&str> = data["changes"]
        .as_array()
        .unwrap()
        .iter()
        .map(|change| change["package"].as_str().unwrap())
        .collect();
    assert_eq!(
        added,
        [
            "@crosstive/haptics",
            "@crosstive/router",
            "@crosstive/ui",
            "react-native-safe-area-context"
        ]
    );
    // One the app has keeps its version.
    assert!(temp.read("old-app/package.json").contains("4.20.0"));
}

#[test]
fn doctor_reports_a_router_of_another_version() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    install(&app, "@crosstive/router", "0.0.1", &[]);
    let data = crosstive(&app, &["doctor", "--json"]).data();
    let found = finding(&data, "modules/runtime-version-mismatch");
    assert_eq!(
        (&found["actual"], &found["expected"]),
        (&json!("0.0.0"), &json!("0.0.1"))
    );

    // One released alone names the runtime it was built for.
    install(&app, "@crosstive/router", "0.0.1", &[]);
    let path = app.join("node_modules/@crosstive/router/package.json");
    fs::write(
        &path,
        r#"{ "version": "0.0.1", "peerDependencies": { "crosstive": "0.0.0" } }"#,
    )
    .unwrap();
    let data = crosstive(&app, &["doctor", "--json"]).data();
    assert!(!finding_ids(&data).contains(&"modules/runtime-version-mismatch"));
}

/// Answers npm's lookups on a free port until the test ends.
fn fake_registry(package: &'static str, body: &'static str) -> String {
    use std::io::{BufRead, BufReader, Write};
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let address = format!("http://{}", listener.local_addr().unwrap());
    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let mut stream = stream.unwrap();
            let mut lines = BufReader::new(stream.try_clone().unwrap()).lines();
            let request = lines.next().unwrap().unwrap();
            while lines.next().is_some_and(|line| !line.unwrap().is_empty()) {}
            let found = request.contains(&package.replace('/', "%2F"));
            let (status, body) = if found { (200, body) } else { (404, "{}") };
            write!(
                stream,
                "HTTP/1.1 {status} X\r\ncontent-length: {}\r\nconnection: close\r\n\r\n{body}",
                body.len()
            )
            .unwrap();
        }
    });
    address
}

#[test]
fn add_takes_the_newest_module_built_for_the_runtime() {
    let temp = Temp::new();
    let app = create_app(&temp);
    let registry = fake_registry(
        "@crosstive/audio",
        r#"{ "versions": {
            "0.0.0": { "peerDependencies": { "crosstive": "0.0.0" } },
            "0.0.2": { "peerDependencies": { "crosstive": "0.0.0" } },
            "0.0.10": { "peerDependencies": { "crosstive": "0.0.0" } },
            "0.0.11": { "peerDependencies": { "crosstive": "0.0.0" }, "deprecated": "x" },
            "0.0.12": { "peerDependencies": { "crosstive": "0.0.12" } },
            "0.1.0": { "peerDependencies": { "crosstive": "0.0.0" } }
        } }"#,
    );
    let path = std::env::var("PATH").unwrap();
    let online = [
        ("PATH", path.as_str()),
        ("npm_config_registry", registry.as_str()),
    ];
    let data = crosstive_with(&app, &["add", "audio", "--json"], &online).data();
    assert_eq!(data["changes"][0]["to"], "0.0.10");
    // The registry had no answer for the router the app already has.
    assert_eq!(data["newest"], false);

    // Without the registry, a later fix stays, and the output says so.
    let run = crosstive(&app, &["add", "kv"]);
    assert!(run.stdout.contains("Added @crosstive/kv 0.0.0"));
    assert!(!run.stdout.contains("@crosstive/audio"));
    assert!(run.stdout.contains("The npm registry did not answer"));
}

#[test]
fn doctor_ignores_a_ui_package_that_only_another_app_uses() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    temp.write(
        "node_modules/@crosstive/ui/package.json",
        r#"{ "name": "@crosstive/ui", "version": "0.0.1" }"#,
    );
    let data = crosstive(&app, &["doctor", "--json"]).data();
    assert!(
        !data
            .to_string()
            .contains("modules/runtime-version-mismatch")
    );
}

#[test]
fn add_pins_official_modules_to_the_runtime_version() {
    let temp = Temp::new();
    let app = create_app(&temp);
    let manifest = || -> Value {
        serde_json::from_str(&fs::read_to_string(app.join("package.json")).unwrap()).unwrap()
    };
    let before = manifest();

    // Nothing is installed yet, so no lockfile names the package manager.
    let agent = [("npm_config_user_agent", "yarn/1.22.22 npm/? node/v24.3.0")];
    let run = crosstive_with(&app, &["add", "kv", "--json"], &agent);
    assert_eq!(run.data()["next"][0], "yarn install");
    fs::write(
        app.join("package.json"),
        serde_json::to_string_pretty(&before).unwrap(),
    )
    .unwrap();

    let run = crosstive(&app, &["add", "kv", "@crosstive/device", "kv", "--json"]);
    let data = run.data();
    assert_eq!(data["version"], "0.0.0");
    assert_eq!(
        data["changes"],
        json!([
            { "package": "@crosstive/device", "from": null, "to": "0.0.0" },
            { "package": "@crosstive/kv", "from": null, "to": "0.0.0" },
        ])
    );
    // The app builds with SwiftPM, so no pods wait to be installed.
    // The next build installs them; no step in between is the developer's.
    let next: Vec<&str> = data["next"]
        .as_array()
        .unwrap()
        .iter()
        .map(|step| step.as_str().unwrap())
        .collect();
    assert_eq!(next[0], "npm install");
    // `create` wrote `web/`, so its bundle is out of date too.
    assert_eq!(
        next[next.len() - 2..],
        ["npx crosstive run android", "npx crosstive build web"]
    );
    assert_eq!(
        next.contains(&"npx crosstive run ios"),
        cfg!(target_os = "macos")
    );
    assert_eq!(next.len(), 3 + usize::from(cfg!(target_os = "macos")));
    let after = manifest();
    assert_eq!(after["dependencies"]["@crosstive/kv"], "0.0.0");
    assert_eq!(after["scripts"], before["scripts"]);
    let names: Vec<_> = after["dependencies"].as_object().unwrap().keys().collect();
    let mut sorted = names.clone();
    sorted.sort();
    assert_eq!(names, sorted, "dependencies stay in npm's order");

    // A module at another version is moved to the runtime's; a rerun changes nothing.
    let text = fs::read_to_string(app.join("package.json"))
        .unwrap()
        .replace(
            "\"@crosstive/kv\": \"0.0.0\"",
            "\"@crosstive/kv\": \"^1.0.0\"",
        );
    fs::write(app.join("package.json"), text).unwrap();
    let data = crosstive(&app, &["add", "kv", "device", "--json"]).data();
    assert_eq!(
        data["changes"],
        json!([{ "package": "@crosstive/kv", "from": "^1.0.0", "to": "0.0.0" }])
    );
    let run = crosstive(&app, &["add", "kv"]);
    assert!(
        run.stdout
            .starts_with("package.json already has these modules for crosstive 0.0.0.\n"),
        "{}",
        run.stdout
    );

    let run = crosstive(&app, &["add", "no-such-module", "--json"]);
    assert_eq!((run.code, run.error_code().as_str()), (1, "MODULE_UNKNOWN"));
    let run = crosstive(&app, &["add", "no-such-module"]);
    assert!(run.stderr.contains("Beside them there are: router, ui."));
    let run = crosstive(&app, &["add", "expo-camera"]);
    assert!(run.stderr.contains("Did you mean `camera`?"));
    let run = crosstive(&app, &["add", "routr"]);
    assert!(run.stderr.contains("Did you mean `router`?"));
    let run = crosstive(&app, &["add", "--json"]);
    assert_eq!((run.code, run.error_code().as_str()), (2, "INVALID_USAGE"));
}

#[test]
fn add_names_the_keys_a_new_module_needs() {
    let temp = Temp::new();
    let app = create_app(&temp);
    let path = app.join("crosstive.json");
    let mut config: Value = serde_json::from_str(&fs::read_to_string(&path).unwrap()).unwrap();
    config["ios"]["infoPlist"]["NSCameraUsageDescription"] = json!("Scans a code.");
    fs::write(&path, config.to_string()).unwrap();

    // Only what `crosstive.json` lacks, on both platforms.
    let data = crosstive(&app, &["add", "image-picker", "kakao-login", "--json"]).data();
    assert_eq!(
        data["configure"],
        json!([
            "ios.infoPlist.NSMicrophoneUsageDescription",
            "ios.infoPlist.KAKAO_APP_KEY",
            "android.values.kakao_app_key",
        ])
    );
    let run = crosstive(&app, &["add", "sensors"]);
    assert!(
        run.stdout.contains(
            "Set in crosstive.json before you build:\n  \
             ios.infoPlist.NSMotionUsageDescription  https://crosstive.hyo.dev/modules/sensors\n"
        ),
        "{}",
        run.stdout
    );
    let data = crosstive(&app, &["add", "kv", "--json"]).data();
    assert_eq!(data["configure"], json!([]));
}

#[test]
fn add_keeps_line_ends_and_refuses_a_package_json_it_cannot_edit() {
    let temp = Temp::new();
    temp.write(
        "package.json",
        "{\r\n  \"dependencies\": {\r\n    \"crosstive\": \"0.0.0\"\r\n  }\r\n}\r\n",
    );
    temp.write("yarn.lock", "");
    temp.write("app/package.json", "{}\n");
    let run = crosstive(&temp.0, &["add", "kv", "--json"]);
    // Without a crosstive.json, the app keeps its native projects by hand.
    assert_eq!(
        run.data()["next"],
        json!(["yarn install", "npx crosstive doctor"])
    );
    let text = temp.read("package.json");
    assert_eq!(text.matches('\n').count(), text.matches("\r\n").count());
    // An app in a workspace has its lockfile above it.
    let run = crosstive(&temp.path("app"), &["add", "kv", "--json"]);
    assert_eq!(run.data()["next"][0], "yarn install");

    for text in [
        "[]",
        "{ \"dependencies\": null }",
        "{ \"dependencies\": [] }",
    ] {
        temp.write("package.json", text);
        let run = crosstive(&temp.0, &["add", "kv", "--json"]);
        assert_eq!((run.code, run.error_code().as_str()), (1, "IO_ERROR"));
        assert_eq!(temp.read("package.json"), text);
    }
}

// modules list

#[test]
fn modules_list_shows_installed_modules_and_their_requirements() {
    let temp = Temp::new();
    let app = app_with_module(&temp);
    install_module(&app, "echo", "0.0.0");
    let run = crosstive(&app, &["modules", "list", "--json"]);
    assert_eq!(run.code, 0, "{}", run.stdout);
    golden("modules-list.json", &pretty(&run.data()));

    let text = crosstive(&app, &["modules", "list"]).stdout;
    golden("modules-list.txt", &text);

    let empty = Temp::new();
    empty.write("package.json", "{}");
    assert_eq!(
        crosstive(&empty.0, &["modules", "list"]).stdout,
        "No Crosstive module is installed.\n"
    );
}

// module new, generate

#[test]
fn module_new_scaffolds_a_module_that_generates() {
    for kind in ["rust", "platform"] {
        let temp = Temp::new();
        let run = crosstive(
            &temp.0,
            &["module", "new", "secure-store", "--kind", kind, "--json"],
        );
        assert_eq!(run.code, 0, "{}", run.stdout);
        let data = run.data();
        assert_eq!(data["module"], "modules/secure-store");
        let mut written: Vec<String> = serde_json::from_value(data["files"].clone()).unwrap();
        written.sort();
        assert_eq!(written, temp.files(""));
        golden(
            &format!("module-new/{kind}-files.txt"),
            &(written.join("\n") + "\n"),
        );
        golden(
            &format!("module-new/{kind}-package.json"),
            &temp.read("modules/secure-store/package.json"),
        );
        assert_eq!(
            temp.read("modules/secure-store/crosstive-module.json"),
            "{\n  \"status\": \"spec\"\n}\n"
        );
        assert!(
            temp.read("modules/secure-store/types/index.d.ts")
                .contains("greet(name: string): string")
        );

        let check = crosstive(&temp.0, &["generate", "--check", "--json"]);
        assert_eq!(check.code, 0, "{}", check.stdout);
        assert_eq!(
            check.data(),
            json!({ "modules": ["modules/secure-store"], "changes": [] })
        );

        let again = crosstive(
            &temp.0,
            &["module", "new", "secure-store", "--kind", kind, "--json"],
        );
        assert_eq!(
            (again.code, again.error_code().as_str()),
            (1, "MODULE_EXISTS")
        );
    }
}

#[test]
fn module_new_starts_a_module_at_the_release_version() {
    let temp = Temp::new();
    let new = ["module", "new", "store", "--kind", "platform"];
    let version = [("CROSSTIVE_PACKAGE_VERSION", "1.4.0")];
    assert_eq!(crosstive_with(&temp.0, &new, &version).code, 0);
    let package: Value = serde_json::from_str(&temp.read("modules/store/package.json")).unwrap();
    assert_eq!(package["version"], "1.4.0");
    assert_eq!(package["peerDependencies"]["crosstive"], "1.4.0");
    // The crates are not released: they stay at 0.0.0.
    let spec = temp.read("modules/store/spec/Cargo.toml");
    assert!(spec.contains("\nversion = \"0.0.0\"\n"), "{spec}");
}

#[test]
fn module_new_rejects_a_name_that_is_not_kebab_case() {
    let temp = Temp::new();
    let run = crosstive(
        &temp.0,
        &["module", "new", "SecureStore", "--kind", "rust", "--json"],
    );
    assert_eq!((run.code, run.error_code().as_str()), (2, "INVALID_USAGE"));
    assert_eq!(temp.files(""), Vec::<String>::new());
}

#[test]
fn module_new_writes_nothing_when_it_refuses() {
    let temp = Temp::new();
    temp.write("packages/conformance/suites/store.json", "{}\n");
    let run = crosstive(
        &temp.0,
        &["module", "new", "store", "--kind", "rust", "--json"],
    );
    assert_eq!((run.code, run.error_code().as_str()), (1, "MODULE_EXISTS"));
    let run = crosstive(
        &temp.0,
        &["module", "new", "string", "--kind", "rust", "--json"],
    );
    assert_eq!((run.code, run.error_code().as_str()), (2, "INVALID_USAGE"));
    assert_eq!(temp.files(""), ["packages/conformance/suites/store.json"]);
}

#[test]
fn build_rust_refuses_a_directory_without_modules() {
    let temp = Temp::new();
    let run = crosstive(&temp.0, &["build-rust", "--json"]);
    assert_eq!((run.code, run.error_code().as_str()), (1, "NO_MODULES"));
}

#[test]
fn build_rust_says_how_to_get_rustup() {
    let temp = Temp::new();
    let new = ["module", "new", "word-count", "--kind", "rust"];
    assert_eq!(crosstive(&temp.0, &new).code, 0);
    let run = crosstive(&temp.0, &["build-rust", "--json"]);
    assert_eq!((run.code, run.error_code().as_str()), (1, "BUILD_FAILED"));
    let message = run.envelope()["error"]["message"].to_string();
    assert!(message.contains("rustup is not installed"), "{message}");
    assert!(message.contains("https://rustup.rs"), "{message}");
}

#[test]
fn generate_reports_and_repairs_drift() {
    let temp = Temp::new();
    assert_eq!(
        crosstive(&temp.0, &["generate", "--json"]).error_code(),
        "NO_MODULES"
    );
    crosstive(&temp.0, &["module", "new", "store", "--kind", "platform"]);

    temp.write("modules/store/types/index.d.ts", "// edited by hand\n");
    fs::remove_file(temp.path("modules/store/spec.ir.json")).unwrap();
    temp.write("modules/store/generated/left-over.txt", "old");
    let expected = json!([
        { "path": "modules/store/spec.ir.json", "change": "created" },
        { "path": "modules/store/types/index.d.ts", "change": "updated" },
        { "path": "modules/store/generated/left-over.txt", "change": "removed" },
    ]);
    let check = crosstive(&temp.0, &["generate", "--check", "--json"]);
    assert_eq!(check.code, 1);
    assert_eq!(check.data()["changes"], expected);
    assert!(temp.path("modules/store/generated/left-over.txt").is_file());

    let text = crosstive(&temp.0, &["generate", "--check"]);
    assert_eq!(text.code, 1);
    assert!(
        text.stdout
            .contains("modules/store/types/index.d.ts is out of date.\n")
    );

    let fix = crosstive(&temp.0, &["generate", "--json"]);
    assert_eq!(fix.code, 0);
    assert_eq!(fix.data()["changes"], expected);
    assert_eq!(crosstive(&temp.0, &["generate", "--check"]).code, 0);

    temp.write(
        "modules/store/spec/src/lib.rs",
        "#[crosstive::module(name = \"store\", kind = \"platform\")]\npub trait Store {}\n",
    );
    let broken = crosstive(&temp.0, &["generate", "--json"]);
    assert_eq!(
        (broken.code, broken.error_code().as_str()),
        (1, "SPEC_INVALID")
    );
    let message = broken.envelope()["error"]["message"]
        .as_str()
        .unwrap()
        .to_owned();
    assert!(
        message.contains("modules/store/spec/src/lib.rs:1:"),
        "{message}"
    );
}

#[test]
fn generate_starts_only_a_platform_module_with_the_app() {
    let temp = Temp::new();
    crosstive(&temp.0, &["module", "new", "store", "--kind", "platform"]);
    crosstive(&temp.0, &["module", "new", "count", "--kind", "rust"]);
    let declaration = r#"{ "status": "spec", "startsAtLaunch": true }"#;

    temp.write("modules/store/crosstive-module.json", declaration);
    assert_eq!(crosstive(&temp.0, &["generate", "--check"]).code, 0);
    let bridge = temp.read("modules/store/generated/ios/StoreBridge.swift");
    assert!(bridge.contains("@_cdecl(\"cts_store_launch\")"), "{bridge}");

    temp.write("modules/count/crosstive-module.json", declaration);
    let refused = crosstive(&temp.0, &["generate", "--json"]);
    assert_eq!(refused.error_code(), "SPEC_INVALID");
    let message = refused.envelope()["error"]["message"].to_string();
    assert!(message.contains("`startsAtLaunch` needs"), "{message}");
}

// doctor

#[test]
fn doctor_passes_a_fresh_app_and_lists_what_it_could_not_check() {
    let temp = Temp::new();
    let app = app_with_module(&temp);
    install_module(&app, "echo", "0.0.0");
    for library in [
        "rust/dist/CrosstiveEchoRust.xcframework/Info.plist",
        "rust/dist/android/arm64-v8a/libcts_echo.a",
        "rust/dist/android/armeabi-v7a/libcts_echo.a",
        "rust/dist/android/x86/libcts_echo.a",
        "rust/dist/android/x86_64/libcts_echo.a",
    ] {
        temp.write(
            &format!("my-app/node_modules/@crosstive/echo/{library}"),
            "",
        );
    }
    assert_eq!(build_all(&app, &[]).code, 0);

    let run = crosstive(&app, &["doctor", "--json"]);
    assert_eq!(run.code, 0, "{}", run.stdout);
    let data = run.data();
    assert_eq!(data["findings"], json!([]));
    assert_eq!(
        (data["errorCount"].as_u64(), data["warningCount"].as_u64()),
        (Some(0), Some(0))
    );
    let skipped: Vec<&str> = data["notCheckedLocally"]
        .as_array()
        .unwrap()
        .iter()
        .map(|entry| entry["id"].as_str().unwrap())
        .collect();
    // No tool is on PATH in this test, and no Android SDK is named.
    for id in [
        "env/node-version-unsupported",
        "env/jdk-version-unsupported",
        "env/ndk-not-installed",
    ] {
        assert!(skipped.contains(&id), "{id} is not in {skipped:?}");
    }
    let text = crosstive(&app, &["doctor"]);
    assert!(
        text.stdout
            .ends_with(&format!(" {} checks not run.\n", skipped.len())),
        "{}",
        text.stdout
    );
    assert!(text.stdout.contains("Not checked here:\n"));
}

#[test]
fn doctor_fails_on_a_package_json_it_cannot_read() {
    let temp = Temp::new();
    let app = create_app(&temp);
    temp.write("my-app/package.json", "{");
    let run = crosstive(&app, &["doctor", "--json"]);
    assert_eq!((run.code, run.error_code().as_str()), (1, "IO_ERROR"));
}

#[test]
fn doctor_finds_a_config_that_breaks_its_rules() {
    let temp = Temp::new();
    let app = app_with_module(&temp);
    temp.write(
        "my-app/crosstive.json",
        "{\n  \"name\": \"MyApp\",\n  \"android\": { \"pkg\": \"a.b\" }\n}\n",
    );
    let run = crosstive(&app, &["doctor", "--json"]);
    assert_eq!(run.code, 1);
    let data = run.data();
    let found = finding(&data, "config/invalid");
    assert_eq!(found["level"], "error");
    assert_eq!(found["file"], "crosstive.json");
    assert_eq!(found["line"], 3);

    // The app is built from its config, so nothing says to edit it by hand.
    assert_eq!(data["errorCount"], 1);
    for id in ["modules/font-missing", "modules/android-permission-missing"] {
        assert!(
            data["notCheckedLocally"]
                .as_array()
                .unwrap()
                .iter()
                .any(|entry| entry["id"] == id)
        );
    }
}

#[test]
fn doctor_finds_a_file_that_the_config_names_and_the_app_lacks() {
    let temp = Temp::new();
    let app = app_with_module(&temp);
    let config = temp.read("my-app/crosstive.json");
    temp.write(
        "my-app/crosstive.json",
        &config.replacen('{', "{ \"fonts\": [\"asets/Inter.ttf\"],", 1),
    );
    // Before the first build too, and once for all platforms.
    let run = crosstive(&app, &["doctor", "--json"]);
    assert_eq!(run.code, 1);
    let data = run.data();
    let found = finding(&data, "config/invalid");
    assert_eq!(
        found["message"],
        "crosstive.json names asets/Inter.ttf, which does not exist."
    );
    let ids = finding_ids(&data);
    assert_eq!(ids.iter().filter(|id| **id == "config/invalid").count(), 1);
}

#[test]
fn doctor_finds_native_projects_that_drifted_from_the_config() {
    let temp = Temp::new();
    let app = app_with_module(&temp);
    assert_eq!(build_all(&app, &[]).code, 0);
    assert_eq!(crosstive(&app, &["doctor"]).code, 0);

    // A hand edit to a file a build writes.
    let manifest = "my-app/android/app/src/main/AndroidManifest.xml";
    temp.write(
        manifest,
        &temp
            .read(manifest)
            .replace("android.permission.CAMERA", "android.permission.NFC"),
    );
    let run = crosstive(&app, &["doctor", "--json"]);
    assert_eq!(run.code, 1);
    let data = run.data();
    let drift = finding(&data, "native/config-drift");
    assert_eq!(drift["file"], "android/app/src/main/AndroidManifest.xml");
    assert_eq!(
        drift["fix"],
        "Build the app again: `npx crosstive build android`."
    );
    // The module's permission is gone from the manifest too.
    let permission = finding(&data, "modules/android-permission-missing");
    assert!(
        permission["message"]
            .as_str()
            .unwrap()
            .contains("android.permission.CAMERA")
    );
    assert_eq!(data["errorCount"], 2);
}

#[test]
fn doctor_warns_about_a_native_directory_crosstive_did_not_create() {
    let temp = Temp::new();
    let app = app_with_module(&temp);
    assert_eq!(build_all(&app, &[]).code, 0);
    fs::remove_file(app.join("ios/.crosstive-native.json")).unwrap();
    let run = crosstive(&app, &["doctor", "--json"]);
    // A warning does not change the exit code.
    assert_eq!(run.code, 0, "{}", run.stdout);
    let data = run.data();
    assert_eq!(finding_ids(&data), ["native/directory-unmanaged"]);
    assert_eq!(data["findings"][0]["level"], "warning");
    assert_eq!(data["findings"][0]["file"], "ios/");
    assert_eq!(data["warningCount"], 1);
}

#[test]
fn doctor_finds_the_new_architecture_turned_off() {
    let temp = Temp::new();
    let app = app_with_module(&temp);
    assert_eq!(build_all(&app, &[]).code, 0);
    let properties = "my-app/android/gradle.properties";
    temp.write(
        properties,
        &temp
            .read(properties)
            .replace("newArchEnabled=true", "newArchEnabled=false"),
    );
    let plist = "my-app/ios/MyApp/Info.plist";
    temp.write(
        plist,
        &temp.read(plist).replace(
            "<key>RCTNewArchEnabled</key>\n\t<true/>",
            "<key>RCTNewArchEnabled</key>\n\t<false/>",
        ),
    );
    let data = crosstive(&app, &["doctor", "--json"]).data();
    let found: Vec<&Value> = data["findings"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|finding| finding["id"] == "rn/new-architecture-disabled")
        .collect();
    assert_eq!(found.len(), 2);
    assert_eq!(found[0]["file"], "android/gradle.properties");
    assert_eq!(found[0]["line"], 35);
    assert_eq!(found[1]["file"], "ios/MyApp/Info.plist");
    assert!(found[1]["line"].as_u64().unwrap() > 30);
}

#[test]
fn doctor_finds_a_second_react_native_beside_react_native_tvos() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    let fork = "npm:react-native-tvos@0.88.1-0";
    let lists = "@react-native-tvos/virtualized-lists";
    let manifest = json!({
        "name": "react-native-tvos",
        "version": "0.88.1-0",
        "dependencies": { lists: "0.88.1-0" },
    });
    install(
        &app,
        "react-native",
        fork,
        &[("package.json", pretty(&manifest))],
    );
    install(&app, lists, "0.88.1-0", &[]);
    let data = crosstive(&app, &["doctor", "--json"]).data();
    assert!(!finding_ids(&data).contains(&"rn/react-native-duplicated"));

    // npm, without an override, nests the fork's packages with React Native itself.
    let nested = "my-app/node_modules/react-native/node_modules";
    temp.write(
        &format!("{nested}/{lists}/package.json"),
        "{ \"name\": \"@react-native-tvos/virtualized-lists\" }\n",
    );
    temp.write(
        &format!("{nested}/react-native/package.json"),
        "{ \"name\": \"react-native\", \"version\": \"0.88.1\" }\n",
    );
    let data = crosstive(&app, &["doctor", "--json"]).data();
    let found = finding(&data, "rn/react-native-duplicated");
    assert_eq!(found["file"], "package.json");
    assert!(found["fix"].as_str().unwrap().contains(fork));
}

#[test]
fn doctor_finds_what_a_module_requires_and_the_app_lacks() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    install_module(&app, "host", "0.0.0");
    // A build writes the project: the text belongs in crosstive.json.
    let data = crosstive(&app, &["doctor", "--json"]).data();
    let key = finding(&data, "modules/ios-info-plist-key-missing");
    assert_eq!(key["file"], "crosstive.json");
    assert!(
        key["message"]
            .as_str()
            .unwrap()
            .contains("NSCameraUsageDescription")
    );
    // A build refuses to run until the key is set, so the fix says so.
    let permission = finding(&data, "modules/android-permission-missing");
    assert_eq!(
        permission["fix"],
        "Build the app again once the `ios.infoPlist` keys above are set."
    );

    // An app that maintains its native projects by hand: the plist itself.
    fs::remove_file(app.join("crosstive.json")).unwrap();
    let run = crosstive(&app, &["doctor", "--json"]);
    assert_eq!(run.code, 1);
    let data = run.data();
    assert_eq!(
        finding(&data, "modules/ios-info-plist-key-missing")["file"],
        "ios/MyApp/Info.plist"
    );
    assert!(
        finding(&data, "modules/android-permission-missing")["fix"]
            .as_str()
            .unwrap()
            .starts_with("Add `<uses-permission android:name=\"android.permission.CAMERA\" />`")
    );

    // A module that declares the permission in its own manifest needs nothing.
    temp.write(
        "my-app/node_modules/@crosstive/host/android/AndroidManifest.xml",
        "<manifest><uses-permission android:name=\"android.permission.CAMERA\" /></manifest>",
    );
    let plist = "my-app/ios/MyApp/Info.plist";
    temp.write(
        plist,
        &temp.read(plist).replace(
            "<dict>\n",
            "<dict>\n\t<key>NSCameraUsageDescription</key>\n\t<string>Scans.</string>\n",
        ),
    );
    let run = crosstive(&app, &["doctor", "--json"]);
    assert_eq!(run.code, 0, "{}", run.stdout);
    assert_eq!(run.data()["findings"], json!([]));
}

#[test]
fn doctor_finds_a_font_that_a_hand_kept_project_lacks() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    assert_eq!(build_all(&app, &[]).code, 0);
    install_font_package(&app, "some-icons", "fonts/Icons.ttf");
    let id = "modules/font-missing";
    // A build adds the font itself.
    let data = crosstive(&app, &["doctor", "--json"]).data();
    assert!(!finding_ids(&data).contains(&id));

    fs::remove_file(app.join("crosstive.json")).unwrap();
    let run = crosstive(&app, &["doctor", "--json"]);
    assert_eq!(run.code, 1);
    let data = run.data();
    let found: Vec<_> = data["findings"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|finding| finding["id"] == id)
        .collect();
    let assets = "android/app/src/main/assets/fonts";
    assert_eq!(found.len(), 2, "{}", run.stdout);
    assert_eq!(found[0]["file"], "ios/MyApp/Info.plist");
    assert_eq!(found[1]["file"], format!("{assets}/Icons.ttf"));
    assert_eq!(
        found[1]["fix"],
        format!("Copy node_modules/some-icons/fonts/Icons.ttf to {assets}/.")
    );

    let plist = "my-app/ios/MyApp/Info.plist";
    temp.write(
        plist,
        &temp.read(plist).replace(
            "<dict>\n",
            "<dict>\n\t<key>UIAppFonts</key>\n\t<array>\n\t\t<string>Icons.ttf</string>\n\t</array>\n",
        ),
    );
    temp.write(&format!("my-app/{assets}/Icons.ttf"), "some-icons");
    let data = crosstive(&app, &["doctor", "--json"]).data();
    assert!(!finding_ids(&data).contains(&id));
}

#[test]
fn doctor_finds_a_runtime_that_is_missing_or_the_wrong_version() {
    let temp = Temp::new();
    let app = app_with_module(&temp);
    assert_eq!(build_all(&app, &[]).code, 0);
    install_module(&app, "host", "^1.4.0");
    let data = crosstive(&app, &["doctor", "--json"]).data();
    let mismatch = finding(&data, "modules/runtime-version-mismatch");
    assert_eq!(mismatch["expected"], "^1.4.0");
    assert_eq!(mismatch["actual"], "0.0.0");
    assert_eq!(mismatch["file"], "package.json");

    install(&app, "crosstive", "1.9.3", &[]);
    install(&app, "@crosstive/router", "1.9.3", &[]);
    assert_eq!(
        crosstive(&app, &["doctor", "--json"]).data()["findings"],
        json!([])
    );

    let manifest_path = app.join("package.json");
    let mut manifest: Value =
        serde_json::from_str(&fs::read_to_string(&manifest_path).unwrap()).unwrap();
    manifest["dependencies"]
        .as_object_mut()
        .unwrap()
        .remove("crosstive");
    fs::write(&manifest_path, pretty(&manifest)).unwrap();
    let run = crosstive(&app, &["doctor", "--json"]);
    assert_eq!(run.code, 1);
    assert_eq!(finding_ids(&run.data()), ["modules/runtime-missing"]);
}

#[test]
fn doctor_finds_a_rust_module_without_its_prebuilt_libraries() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    install_module(&app, "echo", "0.0.0");
    let properties = "my-app/android/gradle.properties";
    temp.write(
        properties,
        &temp.read(properties).replace(
            "reactNativeArchitectures=armeabi-v7a,arm64-v8a,x86,x86_64",
            "reactNativeArchitectures=arm64-v8a",
        ),
    );
    assert_eq!(build_all(&app, &["--check"]).code, 1);
    temp.write(
        "my-app/node_modules/@crosstive/echo/rust/dist/android/arm64-v8a/libcts_echo.a",
        "",
    );
    let run = crosstive(&app, &["doctor", "--json"]);
    assert_eq!(run.code, 1);
    let data = run.data();
    let missing: Vec<&str> = data["findings"]
        .as_array()
        .unwrap()
        .iter()
        .filter(|finding| finding["id"] == "modules/prebuilt-library-missing")
        .map(|finding| finding["file"].as_str().unwrap())
        .collect();
    assert_eq!(
        missing,
        ["node_modules/@crosstive/echo/rust/dist/CrosstiveEchoRust.xcframework"]
    );
}

#[test]
fn doctor_skips_module_checks_until_dependencies_are_installed() {
    let temp = Temp::new();
    let app = create_app(&temp);
    let run = crosstive(&app, &["doctor", "--json"]);
    assert_eq!(run.code, 0, "{}", run.stdout);
    let data = run.data();
    assert_eq!(data["findings"], json!([]));
    let skipped = data["notCheckedLocally"].as_array().unwrap();
    assert!(skipped.iter().any(|entry| {
        entry["id"] == "modules/runtime-missing"
            && entry["reason"]
                .as_str()
                .unwrap()
                .contains("not in node_modules")
    }));
    assert!(
        skipped
            .iter()
            .any(|entry| entry["id"] == "native/config-drift")
    );
    let text = crosstive(&app, &["doctor"]).stdout;
    assert_eq!(text.matches("Install dependencies first.").count(), 1);
}

#[test]
fn doctor_checks_the_specs_of_a_module_repository() {
    let temp = Temp::new();
    crosstive(&temp.0, &["module", "new", "store", "--kind", "rust"]);
    assert_eq!(
        crosstive(&temp.0, &["doctor", "--json"]).data()["findings"],
        json!([])
    );

    temp.write("modules/store/src/index.ts", "// edited by hand\n");
    let run = crosstive(&temp.0, &["doctor", "--json"]);
    assert_eq!(run.code, 1);
    let data = run.data();
    let drift = finding(&data, "generate/drift");
    assert_eq!(drift["file"], "modules/store/src/index.ts");

    temp.write(
        "modules/store/spec/src/lib.rs",
        "/// Stores things.\n#[crosstive::module(name = \"Store\", kind = \"rust\")]\npub trait Store {\n    fn undocumented(&self);\n}\n",
    );
    let run = crosstive(&temp.0, &["doctor", "--json"]);
    assert_eq!(run.code, 1);
    let data = run.data();
    let invalid = finding(&data, "generate/spec-invalid");
    assert_eq!(invalid["file"], "modules/store/spec/src/lib.rs");
    assert_eq!(invalid["line"], 4);

    let empty = Temp::new();
    let run = crosstive(&empty.0, &["doctor", "--json"]);
    assert_eq!((run.code, run.error_code().as_str()), (1, "NO_PROJECT"));
}

/// Stand-ins for the tools `doctor` asks for their version.
#[cfg(unix)]
fn fake_tools(temp: &Temp, tools: &[(&str, &str)]) -> String {
    use std::os::unix::fs::PermissionsExt;
    for (name, script) in tools {
        let relative = format!("bin/{name}");
        temp.write(&relative, &format!("#!/bin/sh\n{script}\n"));
        fs::set_permissions(temp.path(&relative), fs::Permissions::from_mode(0o755)).unwrap();
    }
    temp.path("bin").to_string_lossy().into_owned()
}

/// React Native explains how to write a Package.swift; the CLI adds the other way.
#[cfg(unix)]
#[test]
fn a_failed_swiftpm_step_names_cocoapods() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    let tools = fake_tools(&temp, &[("node", "exit 1")]);
    let path = format!("{tools}:{}", std::env::var("PATH").unwrap());
    let run = crosstive_with(
        &app,
        &["build", "ios", "--no-compile", "--json"],
        &[("PATH", &path)],
    );
    assert_eq!((run.code, run.error_code().as_str()), (1, "COMMAND_FAILED"));
    assert!(
        run.stdout.contains("build with CocoaPods"),
        "{}",
        run.stdout
    );
}

/// A build checks the native project with the CLI that wrote it, not with an
/// older one from `node_modules`.
#[cfg(unix)]
#[test]
fn the_tools_a_build_starts_use_the_same_cli() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    let used = temp.path("used");
    let record = format!("echo \"$CROSSTIVE_BINARY\" > {}", used.display());
    let tools = fake_tools(&temp, &[("node", &record)]);
    let path = format!("{tools}:{}", std::env::var("PATH").unwrap());
    let run = crosstive_with(
        &app,
        &["run", "android"],
        &[("PATH", &path), ("CROSSTIVE_BINARY", "/older/crosstive")],
    );
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert_eq!(
        fs::canonicalize(fs::read_to_string(used).unwrap().trim()).unwrap(),
        fs::canonicalize(env!("CARGO_BIN_EXE_crosstive")).unwrap()
    );
}

/// React Native's CLI prints some failures and ends with 0.
#[cfg(unix)]
#[test]
fn run_fails_when_react_native_prints_an_error() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    let cli = "my-app/node_modules/react-native/cli.js";
    let run = |script: &str| {
        temp.write(cli, script);
        crosstive_with(&app, &["run", "android", "--json"], &[])
    };
    let failed =
        run("console.error('\\x1b[31m\\x1b[1merror\\x1b[22m\\x1b[39m No device connected.')");
    assert_eq!(
        (failed.code, failed.error_code().as_str()),
        (1, "COMMAND_FAILED")
    );
    assert!(failed.stderr.contains("No device connected."));
    assert!(!failed.stdout.contains("--import"), "{}", failed.stdout);
    for goes_on in [
        "warn an old name",
        "error Cannot start server in new windows",
        "error Failed to check users of device.",
        "error Failed to launch emulator. Reason: none.",
    ] {
        assert_eq!(run(&format!("console.error('{goes_on}')")).code, 0);
    }
}

/// adb lists no device in the first moments after it started.
#[cfg(unix)]
#[test]
fn run_android_waits_for_the_devices_of_an_adb_that_just_started() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    let asked = temp.path("asked");
    let adb = format!(
        "[ \"$1\" = start-server ] && {{ echo 'daemon started' >&2; exit; }}\n\
         echo x >> {0}\n[ $(wc -l < {0}) -lt 3 ] || printf 'emulator-5554\\tdevice\\n'",
        asked.display()
    );
    let tools = fake_tools(&temp, &[("adb", &adb), ("node", "exit 0")]);
    let sdk = temp.path("sdk");
    fs::create_dir_all(&sdk).unwrap();
    std::os::unix::fs::symlink(&tools, sdk.join("platform-tools")).unwrap();
    let path = format!("{tools}:{}", std::env::var("PATH").unwrap());
    let sdk = sdk.to_string_lossy();
    let run = crosstive_with(
        &app,
        &["run", "android"],
        &[("PATH", &path), ("ANDROID_HOME", &sdk)],
    );
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert_eq!(fs::read_to_string(asked).unwrap().lines().count(), 3);
}

/// `run` and `build` leave no step to the developer: the native project, the
/// native libraries, then the compiler, in that order.
#[cfg(unix)]
#[test]
fn run_and_build_update_the_project_then_resolve_libraries_and_compile() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    let log = temp.path("steps.log");
    let record = format!(
        "echo \"$(basename \"$0\") $(basename \"$PWD\"): $*\" >> {}",
        log.display()
    );
    let tools = fake_tools(
        &temp,
        &[("node", &record), ("pod", &record), ("xcodebuild", &record)],
    );
    let path = format!("{tools}:{}", std::env::var("PATH").unwrap());
    let steps = || {
        let text = fs::read_to_string(&log).unwrap_or_default();
        let _ = fs::remove_file(&log);
        text.lines()
            // The path to React Native's CLI differs on every machine.
            .map(|line| line.replace(&*app.canonicalize().unwrap().to_string_lossy(), "<app>"))
            // Nor does it matter what runs before it.
            .map(|line| {
                let words = line.split(' ');
                let kept: Vec<_> = words
                    .filter(|word| !word.starts_with("--import="))
                    .collect();
                kept.join(" ")
            })
            .collect::<Vec<_>>()
    };

    // SwiftPM: the project `create` wrote already links React Native's packages.
    let project = temp.read("my-app/ios/MyApp.xcodeproj/project.pbxproj");
    assert!(project.contains("XCLocalSwiftPackageReference") && !project.contains("Pods"));
    assert!(!temp.read("my-app/ios/Podfile").contains("use_react_native"));
    temp.write(
        "my-app/crosstive.json",
        "{ \"name\": \"MyApp\", \"version\": \"2.0.0\" }\n",
    );
    let run = crosstive_with(
        &app,
        &["run", "ios", "--json", "--device", "My iPhone"],
        &[("PATH", &path)],
    );
    assert_eq!(run.code, 0, "{}", run.stderr);
    assert!(!run.data()["changes"].as_array().unwrap().is_empty());
    assert_eq!(
        steps(),
        [
            "node my-app: <app>/node_modules/react-native/cli.js spm",
            "node my-app: <app>/node_modules/react-native/cli.js run-ios --device My iPhone",
        ]
    );
    assert!(
        temp.read("my-app/ios/MyApp.xcodeproj/project.pbxproj")
            .contains("MARKETING_VERSION = 2.0.0;")
    );

    // Android has no library step.
    assert_eq!(
        crosstive_with(&app, &["run", "android"], &[("PATH", &path)]).code,
        0
    );
    assert_eq!(
        steps(),
        [
            "node my-app: <app>/node_modules/react-native/cli.js run-android --main-activity MainActivity"
        ]
    );

    // A release build has its JavaScript inside, so Metro stays closed.
    let release = ["run", "android", "--mode", "release"];
    assert_eq!(crosstive_with(&app, &release, &[("PATH", &path)]).code, 0);
    assert_eq!(
        steps(),
        [
            "node my-app: <app>/node_modules/react-native/cli.js run-android --main-activity MainActivity --no-packager --mode release"
        ]
    );

    // CocoaPods: `pod install` runs when the Podfile is new, and not again.
    temp.write(
        "my-app/crosstive.json",
        "{ \"name\": \"MyApp\", \"ios\": { \"packageManager\": \"cocoapods\" } }\n",
    );
    assert_eq!(
        crosstive_with(&app, &["run", "ios"], &[("PATH", &path)]).code,
        0
    );
    assert_eq!(steps()[0], "pod ios: install");
    assert!(temp.read("my-app/ios/Podfile").contains("use_react_native"));
    temp.write("my-app/ios/Podfile.lock", "PODS:\n");
    temp.write("my-app/ios/Pods/Manifest.lock", "PODS:\n");
    assert_eq!(
        crosstive_with(&app, &["run", "ios"], &[("PATH", &path)]).code,
        0
    );
    assert_eq!(
        steps(),
        ["node my-app: <app>/node_modules/react-native/cli.js run-ios"]
    );

    // `build` compiles with the platform's tool and passes its arguments on.
    let build = |arguments: &[&str]| {
        let run = crosstive_with(&app, arguments, &[("PATH", &path)]);
        assert_eq!(run.code, 0, "{}", run.stderr);
        run
    };
    build(&["build", "android", "--mode", "release"]);
    assert_eq!(
        steps(),
        ["node my-app: <app>/node_modules/react-native/cli.js build-android --mode release"]
    );
    // A value that starts with a dash is passed on too.
    build(&[
        "build",
        "android",
        "--extra-params",
        "-PreactNativeArchitectures=arm64-v8a",
    ]);
    assert_eq!(
        steps(),
        [
            "node my-app: <app>/node_modules/react-native/cli.js build-android --extra-params -PreactNativeArchitectures=arm64-v8a"
        ]
    );
    let web = build(&["build", "web"]);
    assert_eq!(web.stdout, "web/: up to date.\n");
    assert_eq!(
        steps(),
        [
            "node my-app: <app>/node_modules/react-native/cli.js bundle --platform web --dev false --config web/metro.config.js --entry-file web/index.js --bundle-output web/dist/index.bundle.js --assets-dest web/dist"
        ]
    );
    assert_eq!(
        temp.read("my-app/web/dist/index.html"),
        temp.read("my-app/web/index.html")
    );
    // Rendered pages: a second bundle for the server, then the router's script.
    temp.write(
        "my-app/crosstive.json",
        "{ \"name\": \"MyApp\", \"web\": { \"output\": \"static\" } }\n",
    );
    temp.write("my-app/web/dist/gone.html", "");
    build(&["build", "web", "--", "--minify", "false"]);
    let web = steps();
    assert!(web[0].ends_with("--assets-dest web/dist --minify false"));
    assert!(web[1].ends_with(
        "--entry-file web/server.js --bundle-output web/server.bundle.js --minify false"
    ));
    assert!(web[2].ends_with("/bin/render-web.mjs web static"));
    assert!(!app.join("web/dist/gone.html").exists());
    temp.write("my-app/crosstive.json", "{ \"name\": \"MyApp\" }\n");
    let ios = build(&["build", "ios", "--json", "--mode", "Release"]);
    assert_eq!(ios.data()["platform"], "ios");
    assert_eq!(
        steps(),
        [
            "node my-app: <app>/node_modules/react-native/cli.js spm",
            "node my-app: <app>/node_modules/react-native/cli.js build-ios --mode Release",
        ]
    );
    // `--no-compile` stops when Xcode could build; `--check` starts no tool.
    build(&["build", "ios", "--no-compile"]);
    assert_eq!(
        steps(),
        ["node my-app: <app>/node_modules/react-native/cli.js spm"]
    );
    build(&["build", "ios", "--check"]);
    assert_eq!(steps(), Vec::<String>::new());

    // Apple TV: CocoaPods, then Xcode's own tool on the workspace.
    let manifest_path = app.join("package.json");
    let mut manifest: Value =
        serde_json::from_str(&fs::read_to_string(&manifest_path).unwrap()).unwrap();
    manifest["dependencies"]["react-native"] = "npm:react-native-tvos@0.88.1-0".into();
    fs::write(&manifest_path, pretty(&manifest)).unwrap();
    build(&["build", "tvos"]);
    assert_eq!(
        steps(),
        [
            "pod tvos: install",
            "xcodebuild my-app: -workspace tvos/MyApp.xcworkspace -scheme MyApp -sdk appletvsimulator",
        ]
    );
    build(&["build", "tvos", "--", "-configuration", "Release"]);
    assert_eq!(
        steps()[1],
        "xcodebuild my-app: -workspace tvos/MyApp.xcworkspace -scheme MyApp -configuration Release"
    );
    manifest["dependencies"]["react-native"] = "0.88.1".into();
    fs::write(&manifest_path, pretty(&manifest)).unwrap();

    // A step that fails stops the rest.
    let failing = fake_tools(&temp, &[("node", "exit 7")]);
    let stopped = crosstive_with(&app, &["run", "ios", "--json"], &[("PATH", &failing)]);
    assert_eq!(
        (stopped.code, &*stopped.error_code()),
        (1, "COMMAND_FAILED")
    );

    // React Native's CLI can hide that Xcode had no team to sign the app with.
    let xcode = fake_tools(
        &temp,
        &[("node", "case \"$2\" in spm) ;; *) exit 7 ;; esac")],
    );
    let names_team = |platform: &str, mode: &str| {
        crosstive_with(
            &app,
            &["build", platform, "--json", "--mode", mode],
            &[("PATH", &xcode)],
        )
        .stdout
        .contains("`ios.teamId`")
    };
    assert!(names_team("ios", "Release"));
    assert!(!names_team("ios", "Debug"));
    assert!(!names_team("android", "release"));
    let usage = crosstive(&app, &["run", "web", "--json"]);
    assert_eq!((usage.code, &*usage.error_code()), (2, "INVALID_USAGE"));
}

/// Podfile settings mean nothing to SwiftPM, so they are refused instead of ignored.
#[test]
fn build_refuses_podfile_settings_without_cocoapods() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    temp.write(
        "my-app/crosstive.json",
        "{ \"name\": \"MyApp\", \"ios\": { \"useFrameworks\": \"static\" } }\n",
    );
    let run = build_all(&app, &["--json"]);
    assert_eq!(run.error_code(), "CONFIG_INVALID");
    assert!(run.stdout.contains("ios.packageManager"), "{}", run.stdout);
}

#[cfg(unix)]
#[test]
fn doctor_compares_tools_with_what_react_native_requires() {
    let temp = Temp::new();
    let app = app_with_module(&temp);
    // An app that builds with SwiftPM needs no CocoaPods.
    assert_eq!(build_all(&app, &[]).code, 0);
    let swiftpm = crosstive(&app, &["doctor", "--json"]).stdout;
    assert!(swiftpm.contains("the app builds with SwiftPM"), "{swiftpm}");
    let mut config: Value =
        serde_json::from_str(&fs::read_to_string(app.join("crosstive.json")).unwrap()).unwrap();
    config["ios"]["packageManager"] = "cocoapods".into();
    fs::write(app.join("crosstive.json"), pretty(&config)).unwrap();
    assert_eq!(build_all(&app, &[]).code, 0);
    install(
        &app,
        "react-native",
        "0.88.1",
        &[
            (
                "package.json",
                r#"{ "name": "react-native", "version": "0.88.1", "engines": { "node": "^22.13.0 || ^24.3.0 || >= 26.0.0" } }"#.into(),
            ),
            (
                "scripts/cocoapods/helpers.rb",
                "def self.min_xcode_version_supported\n    return '16.1'\nend\n".into(),
            ),
        ],
    );
    install(
        &app,
        "@react-native/gradle-plugin",
        "0.88.1",
        &[(
            "react-native-gradle-plugin/src/main/kotlin/com/facebook/react/utils/JdkConfiguratorUtils.kt",
            "project.kotlinExtension.jvmToolchain(17)\n".into(),
        )],
    );
    fs::create_dir_all(temp.path("sdk")).unwrap();
    let sdk = temp.path("sdk").to_string_lossy().into_owned();

    let old = fake_tools(
        &temp,
        &[
            ("node", "echo v20.19.0"),
            ("java", "echo 'openjdk version \"11.0.24\" 2024-07-16' >&2"),
            (
                "xcodebuild",
                "echo 'Xcode 15.4'; echo 'Build version 15F31d'",
            ),
            ("pod", "echo 1.15.0"),
        ],
    );
    let run = crosstive_with(
        &app,
        &["doctor", "--json"],
        &[("PATH", &old), ("ANDROID_HOME", &sdk)],
    );
    assert_eq!(run.code, 1);
    let data = run.data();
    let node = finding(&data, "env/node-version-unsupported");
    assert_eq!(node["expected"], "^22.13.0 || ^24.3.0 || >= 26.0.0");
    assert_eq!(node["actual"], "20.19.0");
    assert_eq!(
        finding(&data, "env/jdk-version-unsupported")["actual"],
        "11"
    );
    let ndk = finding(&data, "env/ndk-not-installed");
    assert_eq!(ndk["level"], "warning");
    assert_eq!(ndk["file"], "android/build.gradle");
    let mut expected = vec![
        "env/node-version-unsupported",
        "env/jdk-version-unsupported",
        "env/ndk-not-installed",
    ];
    if cfg!(target_os = "macos") {
        assert_eq!(
            finding(&data, "env/xcode-version-unsupported")["expected"],
            ">=26.4.0"
        );
        assert_eq!(
            finding(&data, "env/cocoapods-version-unsupported")["actual"],
            "1.15.0"
        );
        expected.splice(1..1, ["env/xcode-version-unsupported"]);
        expected.insert(3, "env/cocoapods-version-unsupported");
    }
    assert_eq!(finding_ids(&data), expected);

    let ndk_version = temp
        .read("my-app/android/build.gradle")
        .split("ndkVersion = \"")
        .nth(1)
        .unwrap()
        .split('"')
        .next()
        .unwrap()
        .to_owned();
    fs::create_dir_all(temp.path("sdk/ndk").join(ndk_version)).unwrap();
    let current = fake_tools(
        &temp,
        &[
            ("node", "echo v24.3.0"),
            ("java", "echo 'openjdk version \"17.0.12\" 2024-07-16' >&2"),
            ("xcodebuild", "echo 'Xcode 26.4'"),
            ("pod", "echo 1.16.2"),
        ],
    );
    let run = crosstive_with(
        &app,
        &["doctor", "--json"],
        &[("PATH", &current), ("ANDROID_HOME", &sdk)],
    );
    assert_eq!(run.code, 0, "{}", run.stdout);
    let data = run.data();
    assert_eq!(data["findings"], json!([]));
    if cfg!(target_os = "macos") {
        assert_eq!(data["notCheckedLocally"], json!([]));
    }
}

// init, schema, usage

#[test]
fn init_prints_a_brief_and_writes_nothing() {
    let temp = Temp::new();
    for role in ["app", "module-author"] {
        let run = crosstive(&temp.0, &["init", "--role", role]);
        assert_eq!(run.code, 0);
        assert!(run.stdout.starts_with("# Crosstive brief: "), "{role}");
        let data = crosstive(&temp.0, &["init", "--role", role, "--json"]).data();
        assert_eq!(data["role"], role);
        assert_eq!(data["brief"], run.stdout);
    }
    let run = crosstive(&temp.0, &["init", "--role", "designer", "--json"]);
    assert_eq!((run.code, run.error_code().as_str()), (2, "INVALID_USAGE"));
    assert_eq!(crosstive(&temp.0, &["init", "--json"]).code, 2);
    assert_eq!(temp.files(""), Vec::<String>::new());
}

#[test]
fn schema_describes_every_command_and_the_config() {
    let temp = Temp::new();
    let run = crosstive(&temp.0, &["schema", "--json"]);
    assert_eq!(run.code, 0);
    golden("schema.json", &pretty(&run.data()));

    let all = run.data();
    let create = crosstive(&temp.0, &["schema", "create", "--json"]).data();
    assert_eq!(create, all["commands"]["create"]);
    let list = crosstive(&temp.0, &["schema", "modules", "list", "--json"]).data();
    assert_eq!(list, all["commands"]["modules list"]);
    let config = crosstive(&temp.0, &["schema", "config", "--json"]).data();
    assert_eq!(config, all["config"]);
    assert_eq!(config["required"], json!(["name"]));

    let text = crosstive(&temp.0, &["schema", "build"]);
    assert!(
        text.stdout
            .starts_with("Usage: crosstive build <platform> [arguments]... [flags]\n"),
        "{}",
        text.stdout
    );
    let run = crosstive(&temp.0, &["schema", "modules", "--json"]);
    assert_eq!((run.code, run.error_code().as_str()), (2, "INVALID_USAGE"));
    assert_eq!(temp.files(""), Vec::<String>::new());
}

#[test]
fn invalid_usage_exits_2_and_stays_one_json_object() {
    let temp = Temp::new();
    for arguments in [
        &["frobnicate", "--json"][..],
        &["build", "windows", "--json"],
        &["create", "--json"],
        &["doctor", "--fix", "--json"],
        &["build-rust", "--android-abi", "mips", "--json"],
    ] {
        let run = crosstive(&temp.0, arguments);
        assert_eq!(run.code, 2, "{arguments:?}");
        assert_eq!(run.error_code(), "INVALID_USAGE", "{arguments:?}");
        assert_eq!(run.stderr, "", "{arguments:?}");
    }
    let run = crosstive(&temp.0, &["frobnicate"]);
    assert_eq!(run.code, 2);
    assert_eq!(run.stdout, "");
    assert!(run.stderr.starts_with("Unknown command `frobnicate`."));

    let help = crosstive(&temp.0, &["--help"]);
    assert_eq!(help.code, 0);
    assert!(
        help.stdout
            .starts_with("Usage: crosstive <command> [flags]")
    );
    let version = crosstive(&temp.0, &["--version"]);
    assert_eq!(
        version.stdout,
        format!("crosstive {}\n", env!("CARGO_PKG_VERSION"))
    );
}

// README

/// The README is where people look these up; it lists every one.
#[test]
fn the_readme_lists_every_command_code_and_finding() {
    let readme =
        fs::read_to_string(Path::new(env!("CARGO_MANIFEST_DIR")).join("README.md")).unwrap();
    let temp = Temp::new();
    let schema = crosstive(&temp.0, &["schema", "--json"]).data();
    for command in schema["commands"].as_object().unwrap().keys() {
        assert!(
            readme.contains(&format!("### `crosstive {command}")),
            "command {command}"
        );
    }
    for (table, key) in [("errorCodes", "code"), ("findings", "id")] {
        for entry in schema[table].as_array().unwrap() {
            let name = entry[key].as_str().unwrap();
            assert!(readme.contains(&format!("| `{name}`")), "{table} {name}");
        }
    }
    for entry in schema["exitCodes"].as_array().unwrap() {
        assert!(
            readme.contains(&format!("| `{}`", entry["code"])),
            "exit code {}",
            entry["code"]
        );
    }
}

#[test]
fn build_adds_the_widgets_of_the_app() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    let read =
        |file: &str| fs::read_to_string(repository().join("modules/widgets").join(file)).unwrap();
    let files = [
        "spec.ir.json",
        "crosstive-module.json",
        "ios-extension/WidgetViews.swift",
        "ios/StoredWidget.swift",
    ];
    install(
        &app,
        "@crosstive/widgets",
        "0.0.0",
        &files.map(|file| (file, read(file))),
    );
    let configure = |widgets: &str| {
        temp.write(
            "my-app/crosstive.json",
            &format!(r#"{{ "name": "MyApp", "widgets": {widgets} }}"#),
        );
    };
    let project = "my-app/ios/MyApp.xcodeproj/project.pbxproj";
    let manifest = "my-app/android/app/src/main/AndroidManifest.xml";

    // An app without widgets gets no empty extension.
    configure("[]");
    for platform in ["ios", "android"] {
        assert_eq!(build(&app, platform, &["--json"]).code, 0);
    }
    assert!(!temp.read(project).contains("MyAppWidgets"));
    assert!(!temp.read(manifest).contains("HomeWidget"));

    configure(
        r#"[
          { "name": "Steps", "title": "Steps \\(\"today\")", "description": "How far you've walked.", "sizes": ["medium", "small", "lock-circle"] },
          { "name": "Door", "title": "Door", "sizes": ["lock-line"] }
        ]"#,
    );
    for platform in ["ios", "android"] {
        let run = build(&app, platform, &["--json"]);
        assert_eq!(run.code, 0, "{}", run.stdout);
        assert_eq!(build(&app, platform, &["--check", "--json"]).code, 0);
    }
    let pbxproj = temp.read(project);
    assert!(pbxproj.contains("/* AppWidgets.swift in Sources */,"));
    assert!(pbxproj.contains("/* StoredWidget.swift in Sources */,"));
    assert_whole_objects(&pbxproj);
    golden(
        "native/AppWidgets.swift",
        &temp.read("my-app/ios/MyAppWidgets/AppWidgets.swift"),
    );
    let plist = temp.read("my-app/ios/MyApp/Info.plist");
    assert!(plist.contains("<key>CrosstiveWidgets</key>"));

    let main = "my-app/android/app/src/main";
    golden(
        "native/AppWidgets.kt",
        &temp.read(&format!("{main}/java/com/example/myapp/AppWidgets.kt")),
    );
    golden(
        "native/home_widget_steps.xml",
        &temp.read(&format!("{main}/res/xml/home_widget_steps.xml")),
    );
    golden(
        "native/home_widgets.xml",
        &temp.read(&format!("{main}/res/values/home_widgets.xml")),
    );
    // Android has no Lock Screen widgets.
    let manifest = temp.read(manifest);
    assert!(manifest.contains("android:name=\".StepsHomeWidget\""));
    assert!(!manifest.contains("DoorHomeWidget"));

    for (widgets, problem) in [
        (
            r#"[{ "name": "My steps", "title": "Steps" }]"#,
            "letters and digits",
        ),
        (r#"[{ "name": "Steps", "title": " " }]"#, "visible text"),
        (
            r#"[{ "name": "Steps", "title": "A" }, { "name": "steps", "title": "B" }]"#,
            "two entries",
        ),
    ] {
        configure(widgets);
        let (code, message) = build_error(&app);
        assert_eq!(code, "CONFIG_INVALID");
        assert!(message.contains(problem), "{message}");
    }
}

#[test]
fn build_adds_the_intents_of_the_app() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    let module = repository().join("modules/app-intents");
    let read = |file: &str| fs::read_to_string(module.join(file)).unwrap();
    let files = ["spec.ir.json", "crosstive-module.json"];
    install(
        &app,
        "@crosstive/app-intents",
        "0.0.0",
        &files.map(|file| (file, read(file))),
    );
    let configure_for = |manager: &str, intents: &str| {
        temp.write(
            "my-app/crosstive.json",
            &format!(
                r#"{{ "name": "MyApp", "ios": {{ "packageManager": "{manager}" }}, "appIntents": {intents} }}"#
            ),
        );
    };
    let configure = |intents: &str| configure_for("swiftpm", intents);
    let project = "my-app/ios/MyApp.xcodeproj/project.pbxproj";
    let delegate = "my-app/ios/MyApp/AppDelegate.swift";

    // An app without intents gets no file.
    configure("[]");
    assert_eq!(build(&app, "ios", &["--json"]).code, 0);
    assert!(!temp.read(project).contains("AppIntents.swift"));
    assert!(!temp.read(delegate).contains("AppIntentsSetup"));

    let intents = r#"[
          {
            "name": "OrderDrink",
            "title": "Order a \"drink\"",
            "description": "Orders a drink to your table.",
            "phrases": ["Order a drink with {app}", "Order {drink} with {app}"],
            "symbol": "cup.and.saucer",
            "summary": "Order {cups} of {drink}",
            "parameters": [
              { "name": "drink", "title": "Drink", "type": "choice", "list": "drinks", "question": "Which drink?" },
              { "name": "side", "title": "Side", "type": "choice", "list": "sides", "optional": true },
              { "name": "cups", "title": "Cups", "type": "number", "optional": true },
              { "name": "note", "title": "Note", "type": "text" },
              { "name": "toGo", "title": "To go", "type": "boolean" },
              { "name": "at", "title": "Time", "type": "date", "optional": true }
            ]
          },
          { "name": "OpenOrders", "title": "Open my orders", "opensApp": true }
        ]"#;
    for manager in ["cocoapods", "swiftpm"] {
        configure_for(manager, intents);
        let run = build(&app, "ios", &["--json"]);
        assert_eq!(run.code, 0, "{}", run.stdout);
        assert_eq!(build(&app, "ios", &["--check", "--json"]).code, 0);
        let pbxproj = temp.read(project);
        assert!(pbxproj.contains("/* AppIntents.swift in Sources */,"));
        assert_whole_objects(&pbxproj);
        assert!(temp.read(delegate).contains("AppIntentsSetup.start()"));
    }
    golden(
        "native/AppIntents.swift",
        &temp.read("my-app/ios/MyApp/AppIntents.swift"),
    );

    let intent = |fields: &str| format!(r#"[{{ "name": "Order", "title": "Order", {fields} }}]"#);
    let drink = r#""parameters": [{ "name": "drink", "title": "Drink", "type": "choice", "list": "drinks" }]"#;
    let cups = r#""parameters": [{ "name": "cups", "title": "Cups", "type": "number" }]"#;
    for (intents, problem) in [
        (
            r#"[{ "name": "My order", "title": "Order" }]"#.to_owned(),
            "letters and digits",
        ),
        (
            r#"[{ "name": "Order", "title": "A" }, { "name": "order", "title": "B" }]"#.to_owned(),
            "two entries",
        ),
        (intent(r#""phrases": ["Order a drink"]"#), "the app's name"),
        (
            intent(&format!(
                r#""phrases": ["Order {{cups}} with {{app}}"], {cups}"#
            )),
            "a `choice`",
        ),
        (
            intent(&format!(
                r#""phrases": ["Order {{cake}} with {{app}}"], {drink}"#
            )),
            "a `choice`",
        ),
        (
            intent(&format!(r#""summary": "Order {{cake}}", {drink}"#)),
            "`summary`",
        ),
        (
            intent(r#""parameters": [{ "name": "app", "title": "App", "type": "text" }]"#),
            "not `app`",
        ),
        (
            intent(r#""parameters": [{ "name": "a", "title": "A", "type": "choice" }]"#),
            "needs a `list`",
        ),
    ] {
        configure(&intents);
        let (code, message) = build_error(&app);
        assert_eq!(code, "CONFIG_INVALID");
        assert!(message.contains(problem), "{message}");
    }
}

#[test]
fn updates_are_signed_for_the_native_code_of_the_app() {
    let temp = Temp::new();
    let app = create_app(&temp);
    install_dependencies(&app);
    let updates = |arguments: &[&str]| {
        let mut words = vec!["updates"];
        words.extend(arguments);
        words.push("--json");
        crosstive(&app, &words)
    };

    // The key is made once, and never lands in Git.
    let made = updates(&["key"]);
    assert_eq!(made.code, 0, "{}", made.stdout);
    let public = made.data()["publicKey"].as_str().unwrap().to_owned();
    assert_eq!(made.data()["created"], true);
    let private = temp.read("my-app/crosstive-updates.key");
    assert!(private.starts_with("-----BEGIN PRIVATE KEY-----"));
    assert!(
        temp.read("my-app/.gitignore")
            .contains("crosstive-updates.key")
    );
    let again = updates(&["key"]);
    assert_eq!(again.data()["created"], false);
    assert_eq!(again.data()["publicKey"], public.as_str());

    let export = ["export", "ios", "android", "--built-in"];
    assert_eq!(updates(&export).error_code(), "CONFIG_INVALID");
    let configure = |version: &str, key: &str| {
        temp.write(
            "my-app/crosstive.json",
            &format!(
                r#"{{ "name": "MyApp", "version": "{version}", "updates": {{ "url": "https://example.com/u", "publicKey": "{key}" }} }}"#
            ),
        );
    };
    configure("1.0.0", &public);
    // Without the module, nothing in the app would ask for an update.
    assert_eq!(
        build(&app, "ios", &["--json"]).error_code(),
        "CONFIG_INVALID"
    );
    let read =
        |file: &str| fs::read_to_string(repository().join("modules/updates").join(file)).unwrap();
    let files = [
        "spec.ir.json",
        "crosstive-module.json",
        "CrosstiveUpdates.podspec",
    ]
    .map(|file| (file, read(file)));
    install(&app, "@crosstive/updates", "0.0.0", &files);
    for platform in ["ios", "android"] {
        let run = build(&app, platform, &["--json"]);
        assert_eq!(run.code, 0, "{}", run.stdout);
        assert_eq!(build(&app, platform, &["--check", "--json"]).code, 0);
    }

    let runtime = |platform: &str| {
        let run = updates(&["runtime", platform]);
        assert_eq!(run.code, 0, "{}", run.stdout);
        run.data()["runtime"].as_str().unwrap().to_owned()
    };
    let ios = runtime("ios");
    assert_ne!(ios, runtime("android"));
    assert!(temp.read("my-app/ios/MyApp/Info.plist").contains(&ios));
    let manifest = temp.read("my-app/android/app/src/main/AndroidManifest.xml");
    assert!(manifest.contains(&runtime("android")));

    // The version of the app says nothing about its native code; that of a module does.
    configure("2.0.0", &public);
    assert_eq!(runtime("ios"), ios);
    install(&app, "@crosstive/updates", "0.0.1", &files);
    assert_ne!(runtime("ios"), ios);
    let refused = updates(&["export", "ios", "--built-in", "--runtime", &ios]);
    assert_eq!(refused.error_code(), "UPDATES_RUNTIME");
    install(&app, "@crosstive/updates", "0.0.0", &files);

    // The app's own Swift files are native code too, whatever else they are named.
    temp.write("my-app/native/ios/Greeting.swift", "let greeting = 1\n");
    let own = runtime("ios");
    assert_ne!(own, ios);
    temp.write("my-app/native/ios/Greeting.swift", "let greeting = 2\n");
    assert_ne!(runtime("ios"), own);
    // Git writes other line ends on Windows, and no picture changes what JavaScript can call.
    let edited = runtime("ios");
    temp.write("my-app/native/ios/Greeting.swift", "let greeting = 2\r\n");
    assert_eq!(runtime("ios"), edited);
    let picture = "my-app/native/android/res/drawable/logo.png";
    temp.write(picture, "a picture");
    let drawn = runtime("android");
    temp.write(picture, "another picture");
    assert_eq!(runtime("android"), drawn);
    fs::remove_dir_all(temp.path("my-app/native/android")).unwrap();
    fs::remove_file(temp.path("my-app/native/ios/Greeting.swift")).unwrap();
    assert_eq!(runtime("ios"), ios);

    let run = updates(&["export", "ios", "--built-in", "--message", "Goes \"back\""]);
    assert_eq!(run.code, 0, "{}", run.stdout);
    let id = run.data()["updates"][0]["id"].clone();
    let written = temp.read(&format!("my-app/build/updates/production/ios-{ios}.json"));
    let envelope: Value = serde_json::from_str(&written).unwrap();
    let text = envelope["update"].as_str().unwrap();
    let update: Value = serde_json::from_str(text).unwrap();
    assert_eq!(update["id"], id);
    assert_eq!(update["message"], "Goes \"back\"");
    assert_eq!(update["runtime"], ios.as_str());
    assert_eq!(update["version"], "2.0.0");
    assert_eq!(update["bundle"], Value::Null);
    assert!(signed(
        &public,
        text,
        envelope["signature"].as_str().unwrap()
    ));

    // Installed apps would refuse what another key signed.
    fs::remove_file(app.join("crosstive-updates.key")).unwrap();
    assert_eq!(
        updates(&["export", "ios", "--built-in"]).error_code(),
        "UPDATES_KEY"
    );
    updates(&["key"]);
    assert_eq!(
        updates(&["export", "ios", "--built-in"]).error_code(),
        "UPDATES_KEY"
    );
}

fn signed(public: &str, text: &str, signature: &str) -> bool {
    use base64ct::{Base64, Encoding};
    use p256::ecdsa::signature::Verifier;
    use p256::ecdsa::{Signature, VerifyingKey};
    use p256::pkcs8::DecodePublicKey;
    let key = VerifyingKey::from_public_key_der(&Base64::decode_vec(public).unwrap()).unwrap();
    let signature = Signature::from_der(&Base64::decode_vec(signature).unwrap()).unwrap();
    key.verify(text.as_bytes(), &signature).is_ok()
}
