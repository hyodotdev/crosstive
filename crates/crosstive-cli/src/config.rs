//! `crosstive.json`: what a build needs to know about an app that the
//! installed modules do not say.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io::ErrorKind;
use std::path::Path;

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::app_intents;
use crate::output::Failure;
use crate::suggest;

pub const FILE: &str = "crosstive.json";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Config {
    /// Name of the Xcode project, the scheme, and the registered component.
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub display_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    /// URL schemes that open the app, such as `myapp` for `myapp://`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub scheme: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub orientation: Option<Orientation>,
    /// Square PNG, at least 1024 pixels wide, relative to the app.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
    /// Icons the app can change to with the AppIcon module, by name.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub alternate_icons: BTreeMap<String, AlternateIcon>,
    /// What other apps can share to this one, with the ShareReceiver module.
    #[serde(default, skip_serializing_if = "ShareReceiver::is_empty")]
    pub share_receiver: ShareReceiver,
    /// The widgets people can add to their screens, which the Widgets module fills.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub widgets: Vec<Widget>,
    /// What people can ask the app for in Siri and Shortcuts, which the AppIntents module answers.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub app_intents: Vec<AppIntent>,
    /// Where the Updates module gets new JavaScript from.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub updates: Option<Updates>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub splash: Option<Splash>,
    /// Font files, each named after the font's PostScript name.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub fonts: Vec<String>,
    /// Language tag to a JSON file of translated `Info.plist` texts.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub locales: BTreeMap<String, String>,
    #[serde(default, skip_serializing_if = "Ios::is_empty")]
    pub ios: Ios,
    #[serde(default, skip_serializing_if = "Android::is_empty")]
    pub android: Android,
    #[serde(default, skip_serializing_if = "Web::is_empty")]
    pub web: Web,
}

/// What `crosstive build web` writes to `web/dist/`.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum WebOutput {
    /// One page that draws every screen in the browser.
    #[default]
    Single,
    /// An HTML file for each page of the app.
    Static,
    /// A module that renders the page of each request.
    Server,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Web {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub output: Option<WebOutput>,
}

/// The host of an app's updates, and the key they are signed with.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Updates {
    /// Where `updates export` files are, without what it names inside.
    pub url: String,
    /// The public half of the key `updates key` made: base64 of its DER form.
    pub public_key: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub channel: Option<String>,
    /// Whether the app looks for updates by itself. It does unless this is `false`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub automatic: Option<bool>,
}

impl Updates {
    pub fn channel(&self) -> &str {
        self.channel.as_deref().unwrap_or("production")
    }

    pub fn is_channel(name: &str) -> bool {
        (1..=64).contains(&name.len())
            && name
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
    }

    /// What the module reads in the installed app.
    pub fn for_app(&self, runtime: &str) -> Value {
        json!({
            "url": self.url,
            "publicKey": self.public_key,
            "channel": self.channel(),
            "runtime": runtime,
            "automatic": self.automatic.unwrap_or(true),
        })
    }
}

/// A widget of the Home Screen or the Lock Screen.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Widget {
    /// What the app calls it in `Widgets.show`.
    pub name: String,
    /// What people see where they pick a widget.
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    /// The first is the one Android starts with. `small` and `medium` unless set.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub sizes: Vec<WidgetSize>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum WidgetSize {
    Small,
    Medium,
    Large,
    ExtraLarge,
    LockCircle,
    LockRectangle,
    LockLine,
}

impl Widget {
    pub fn sizes(&self) -> &[WidgetSize] {
        match self.sizes.is_empty() {
            true => &[WidgetSize::Small, WidgetSize::Medium],
            false => &self.sizes,
        }
    }
}

/// Something people can ask the app for in Siri, Shortcuts, and Spotlight.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AppIntent {
    /// What the app calls it in `AppIntents.onAsked`.
    pub name: String,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    /// What people say to Siri. `{app}` stands for the app's name.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub phrases: Vec<String>,
    /// The SF Symbol beside it. `app` unless set.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub symbol: Option<String>,
    /// Whether it opens the app instead of answering.
    #[serde(default)]
    pub opens_app: bool,
    /// The line Shortcuts shows, with parameters in braces.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub summary: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub parameters: Vec<IntentParameter>,
}

/// Something an intent asks for.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct IntentParameter {
    pub name: String,
    pub title: String,
    #[serde(rename = "type")]
    pub kind: IntentParameterType,
    /// For a `choice`, the list to choose from.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub list: Option<String>,
    /// What Siri asks when it is missing.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub question: Option<String>,
    #[serde(default)]
    pub optional: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum IntentParameterType {
    Text,
    Number,
    Boolean,
    Date,
    Choice,
}

impl IntentParameter {
    pub fn list(&self) -> &str {
        self.list.as_deref().unwrap_or_default()
    }
}

impl AppIntent {
    /// What is wrong with it in `crosstive.json`.
    fn problems(&self) -> Vec<String> {
        let name = &self.name;
        let mut problems = Vec::new();
        let mut check = |is_fine: bool, problem: String| {
            if !is_fine {
                problems.push(format!("{problem} See `{name}` in `appIntents`."));
            }
        };
        check(
            is_name(name),
            "The `name` of an intent must start with a letter and hold only letters and digits."
                .into(),
        );
        let texts = [
            Some(&self.title),
            self.description.as_ref(),
            self.symbol.as_ref(),
        ];
        check(
            texts.into_iter().flatten().all(|text| is_line(text)),
            "`title`, `description`, and `symbol` must be visible text on one line.".into(),
        );
        let mut names = BTreeSet::new();
        for parameter in &self.parameters {
            check(
                is_name(&parameter.name)
                    && parameter.name != "app"
                    && names.insert(parameter.name.to_ascii_lowercase()),
                format!(
                    "Each parameter needs a `name` of its own, of letters and digits, and not `app`, which stands for the app. Got `{}`.",
                    parameter.name
                ),
            );
            let texts = [Some(&parameter.title), parameter.question.as_ref()];
            check(
                texts.into_iter().flatten().all(|text| is_line(text)),
                "The `title` and `question` of a parameter must be visible text on one line."
                    .into(),
            );
            let is_choice = parameter.kind == IntentParameterType::Choice;
            check(
                is_choice == parameter.list.as_deref().is_some_and(is_name),
                format!(
                    "A `choice`, and nothing else, needs a `list`, of letters and digits. Look at `{}`.",
                    parameter.name
                ),
            );
        }
        for phrase in &self.phrases {
            let slots = app_intents::slots(phrase);
            let choices = slots.iter().filter(|slot| **slot != "app").count();
            check(
                is_line(phrase) && is_filled(phrase, &slots) && slots.len() - choices == 1,
                format!(
                    "A phrase must have the app's name in it once, as `{{app}}`. Got `{phrase}`."
                ),
            );
            // Siri learns the choices beforehand. For anything else it asks.
            check(
                choices <= 1
                    && slots.iter().filter(|slot| **slot != "app").all(|slot| {
                        self.parameters.iter().any(|parameter| {
                            parameter.name == *slot
                                && parameter.kind == IntentParameterType::Choice
                                && !parameter.optional
                        })
                    }),
                format!(
                    "Besides `{{app}}`, a phrase can hold one parameter, a `choice` that is not `optional`. Got `{phrase}`."
                ),
            );
        }
        if let Some(summary) = &self.summary {
            let slots = app_intents::slots(summary);
            check(
                is_line(summary)
                    && is_filled(summary, &slots)
                    && slots
                        .iter()
                        .all(|slot| self.parameters.iter().any(|one| one.name == *slot)),
                format!(
                    "`summary` can hold the names of its parameters in braces. Got `{summary}`."
                ),
            );
        }
        problems
    }
}

/// Visible text on one line.
fn is_line(text: &str) -> bool {
    !text.trim().is_empty() && !text.chars().any(char::is_control)
}

/// Whether each brace of `text` belongs to one of its `slots`.
fn is_filled(text: &str, slots: &[&str]) -> bool {
    text.matches('{').count() == slots.len()
        && text.matches('}').count() == slots.len()
        && slots.iter().all(|slot| is_name(slot))
}

/// What other apps can share to this one.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct ShareReceiver {
    /// Every type unless set.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub types: Vec<ShareType>,
    /// The most files in one share.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub max_files: Option<u32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ShareType {
    Image,
    Video,
    Link,
    Text,
    /// Any other file, such as a PDF.
    File,
}

impl ShareReceiver {
    fn is_empty(&self) -> bool {
        *self == Self::default()
    }

    pub fn types(&self) -> &[ShareType] {
        use ShareType::{File, Image, Link, Text, Video};
        match self.types.is_empty() {
            true => &[Image, Video, Link, Text, File],
            false => &self.types,
        }
    }

    pub fn max_files(&self) -> u32 {
        self.max_files.unwrap_or(10)
    }
}

/// Screen orientations the app supports on phones.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Orientation {
    /// Portrait and both landscape orientations.
    Default,
    Portrait,
    Landscape,
}

/// What the system shows while the app starts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Splash {
    /// `#RRGGBB`.
    pub background_color: String,
    /// PNG drawn in the middle, relative to the app.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub image: Option<String>,
    /// Width of the image in points (iOS) and dp (Android).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub image_width: Option<u32>,
    /// What changes while the phone is in dark mode.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub dark: Option<DarkSplash>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DarkSplash {
    /// `#RRGGBB`.
    pub background_color: String,
}

/// How CocoaPods links pods that are built as frameworks.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Linkage {
    Dynamic,
    Static,
}

/// What resolves and builds the iOS app's native libraries.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PackageManager {
    Swiftpm,
    Cocoapods,
}

/// A value a podspec reads from a Ruby global.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum PodfileValue {
    Switch(bool),
    Text(String),
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Ios {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bundle_identifier: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub build_number: Option<String>,
    /// Icon Composer file, drawn instead of `icon`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
    /// The Apple Developer team that signs the app.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub team_id: Option<String>,
    /// URL schemes added to `scheme` on iOS only, such as a sign-in SDK's.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub scheme: Vec<String>,
    /// Entries added to `Info.plist`: text, numbers, booleans, arrays, and
    /// dictionaries.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub info_plist: BTreeMap<String, Value>,
    /// Entries of the app's `.entitlements` file.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub entitlements: BTreeMap<String, Value>,
    /// Files copied into the app bundle, such as `GoogleService-Info.plist`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub files: Vec<String>,
    /// Unset: SwiftPM, and CocoaPods for an app on react-native-tvos.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub package_manager: Option<PackageManager>,
    /// Builds pods as frameworks with this linkage.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub use_frameworks: Option<Linkage>,
    /// Pods that stay static libraries under `use_frameworks`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub static_pods: Vec<String>,
    /// Ruby globals the podspecs of installed libraries read.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub podfile_variables: BTreeMap<String, PodfileValue>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Android {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub package: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub version_code: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub adaptive_icon: Option<AdaptiveIcon>,
    /// Permissions added to the manifest beside the ones modules require.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub permissions: Vec<String>,
    /// `<meta-data>` entries of the `<application>` element.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub meta_data: BTreeMap<String, String>,
    /// Files copied into `android/app/`, such as `google-services.json`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub files: Vec<String>,
    /// Gradle plugins applied to the app, with the artifact that provides each.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub gradle_plugins: Vec<GradlePlugin>,
    /// Maven repositories of installed libraries: `https://` URLs, or paths
    /// inside the app.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub maven_repositories: Vec<String>,
    /// Lines of `gradle.properties`, added to or replacing the template's.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub gradle_properties: BTreeMap<String, String>,
    /// Each is a string resource, and `${name}` in the manifest.
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub values: BTreeMap<String, String>,
    /// Shrinks release builds with R8.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub minify: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub signing: Option<Signing>,
}

/// Names of the environment variables that hold the release key. Gradle reads
/// them; the key itself never enters `crosstive.json` or `android/`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Signing {
    pub store_file: String,
    pub store_password: String,
    pub key_alias: String,
    pub key_password: String,
}

/// One icon of `alternateIcons`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AlternateIcon {
    /// Square PNG, at least 1024 pixels wide, relative to the app.
    pub icon: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub adaptive_icon: Option<AdaptiveIcon>,
}

/// The icon Android 8 and later draw in the launcher's shape.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AdaptiveIcon {
    /// Square PNG, at least 432 pixels wide; the middle two thirds stay visible.
    pub foreground_image: String,
    /// `#RRGGBB`. Needed without `background_image`, which is drawn on it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub background_color: Option<String>,
    /// Square PNG, at least 432 pixels wide.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub background_image: Option<String>,
    /// Square PNG, at least 432 pixels wide, whose shape Android 13 and later draw in the
    /// colors of the user's theme.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub monochrome_image: Option<String>,
}

impl AdaptiveIcon {
    /// What is wrong with the background of the icon at `field`.
    fn background_problem(&self, field: &str) -> Option<String> {
        match &self.background_color {
            Some(color) if !is_color(color) => Some(format!(
                "`{field}.backgroundColor` must be a color like `#1E90FF`. Got `{color}`."
            )),
            None if self.background_image.is_none() => Some(format!(
                "`{field}` needs `backgroundColor` or `backgroundImage`."
            )),
            _ => None,
        }
    }

    /// Every image, with its key.
    pub fn images(&self) -> impl Iterator<Item = (&'static str, &str)> {
        [
            ("foregroundImage", Some(&self.foreground_image)),
            ("backgroundImage", self.background_image.as_ref()),
            ("monochromeImage", self.monochrome_image.as_ref()),
        ]
        .into_iter()
        .filter_map(|(key, path)| Some((key, path?.as_str())))
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct GradlePlugin {
    /// Plugin id, such as `com.google.gms.google-services`.
    pub id: String,
    /// Buildscript classpath coordinate, such as
    /// `com.google.gms:google-services:4.4.2`.
    pub classpath: String,
}

impl Ios {
    fn is_empty(&self) -> bool {
        *self == Self::default()
    }
}

impl Android {
    fn is_empty(&self) -> bool {
        *self == Self::default()
    }
}

impl Web {
    fn is_empty(&self) -> bool {
        *self == Self::default()
    }
}

/// A rule `crosstive.json` breaks, and the line it was found on when known.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Problem {
    pub message: String,
    pub line: Option<usize>,
}

/// What `error` means to someone who writes JSON and no Rust. `path` is the key it is about.
fn plain_message(text: &str, path: &str, error: &serde_json::Error) -> String {
    // serde names the line, which the caller shows; drop its own "at line 3 column 5".
    let whole = error.to_string();
    let message = whole.split(" at line ").next().unwrap_or_default();
    if text.trim().is_empty() {
        return "The file is empty. It needs at least `{ \"name\": \"MyApp\" }`.".to_owned();
    }
    if message.starts_with("EOF while parsing") {
        return "The file ends before its last `}`.".to_owned();
    }
    let line = text.lines().nth(error.line().saturating_sub(1));
    if line.is_some_and(|line| line.contains("//") || line.contains("/*")) && error.is_syntax() {
        return format!("{message}. JSON has no comments.");
    }
    if let Some((got, expected)) = message
        .strip_prefix("invalid type: ")
        .and_then(|rest| rest.split_once(", expected "))
    {
        let expected = match expected {
            "a string" => "text in quotes",
            "u32" | "u64" | "usize" => "a whole number",
            "f64" => "a number",
            "a boolean" => "`true` or `false`",
            "a sequence" => "a list in `[ ]`",
            other if other == "a map" || other.starts_with("struct ") => "an object in `{ }`",
            other => other,
        };
        let got = match got {
            "sequence" => "a list",
            "map" => "an object",
            other => other
                .split_once(' ')
                .map_or(other, |(_, value)| value.trim_matches('`')),
        };
        return format!("`{path}` must be {expected}. Got `{got}`.");
    }
    if let Some((field, listed)) = message
        .strip_prefix("unknown field `")
        .and_then(|rest| rest.split_once("`, expected "))
    {
        if path == "expo" {
            return "`expo` is a key of Expo's app.json. https://crosstive.hyo.dev/getting-started/from-expo lists what each setting is called here.".to_owned();
        }
        if let Some(meant) = suggest::closest(field, listed.split('`').skip(1).step_by(2)) {
            return format!("unknown field `{field}`. Did you mean `{meant}`?");
        }
    }
    message.to_owned()
}

impl Config {
    pub fn new(name: &str) -> Self {
        let id = default_identifier(name);
        Self {
            name: name.to_owned(),
            display_name: None,
            version: None,
            scheme: Vec::new(),
            orientation: None,
            icon: None,
            alternate_icons: BTreeMap::new(),
            share_receiver: ShareReceiver::default(),
            widgets: Vec::new(),
            app_intents: Vec::new(),
            updates: None,
            splash: None,
            fonts: Vec::new(),
            locales: BTreeMap::new(),
            ios: Ios {
                bundle_identifier: Some(id.clone()),
                ..Ios::default()
            },
            android: Android {
                package: Some(id),
                ..Android::default()
            },
            web: Web::default(),
        }
    }

    /// The app without what may change while its native code stays the same.
    pub fn for_runtime_id(&self) -> Self {
        let mut config = self.clone();
        config.version = None;
        config.ios.build_number = None;
        config.android.version_code = None;
        config.updates = None;
        config.ios.icon = None;
        config
    }

    /// Reads `text`, with `${env.NAME}` replaced by what `env` returns.
    pub fn parse(text: &str, env: impl Fn(&str) -> Option<String>) -> Result<Self, Problem> {
        let problem = |path: String, error: serde_json::Error| Problem {
            message: plain_message(text, &path, &error),
            line: Some(error.line()).filter(|line| *line > 0),
        };
        // Read as written first: only that knows the line of a mistake.
        let mut reader = serde_json::Deserializer::from_str(text);
        let mut config: Self = serde_path_to_error::deserialize(&mut reader)
            .map_err(|error| problem(error.path().to_string(), error.into_inner()))?;
        reader
            .end()
            .map_err(|error| problem(String::new(), error))?;
        if text.contains(ENV_OPEN) {
            let mut value: Value =
                serde_json::from_str(text).map_err(|error| problem(String::new(), error))?;
            expand(&mut value, &env).map_err(|message| Problem {
                message,
                line: None,
            })?;
            config = serde_path_to_error::deserialize(value)
                .map_err(|error| problem(error.path().to_string(), error.into_inner()))?;
        }
        match config.problems().into_iter().next() {
            Some(message) => Err(Problem {
                message,
                line: None,
            }),
            None => Ok(config),
        }
    }

    /// Reads `crosstive.json` in `root`.
    pub fn load(root: &Path) -> Result<Self, Failure> {
        let path = root.join(FILE);
        let text = fs::read_to_string(&path).map_err(|error| {
            if error.kind() != ErrorKind::NotFound {
                return Failure::io(&path, &error);
            }
            Failure::new(
                "CONFIG_NOT_FOUND",
                format!(
                    "{} does not exist. Run this in the directory of the app, or `npx crosstive create <dir>` for a new one; an existing React Native app builds with React Native's own commands.",
                    path.display()
                ),
            )
        })?;
        Self::parse(&text, environment).map_err(|problem| {
            let line = problem
                .line
                .map_or(String::new(), |line| format!(":{line}"));
            Failure::new(
                "CONFIG_INVALID",
                format!("{}{line}: {}", path.display(), problem.message),
            )
        })
    }

    pub fn to_json(&self) -> String {
        let mut text = serde_json::to_string_pretty(self).expect("the config serializes");
        text.push('\n');
        text
    }

    pub fn display_name(&self) -> &str {
        self.display_name.as_deref().unwrap_or(&self.name)
    }

    pub fn version(&self) -> &str {
        self.version.as_deref().unwrap_or("1.0.0")
    }

    pub fn ios_bundle_identifier(&self) -> String {
        self.ios
            .bundle_identifier
            .clone()
            .unwrap_or_else(|| default_identifier(&self.name))
    }

    pub fn ios_build_number(&self) -> &str {
        self.ios.build_number.as_deref().unwrap_or("1")
    }

    pub fn android_package(&self) -> String {
        self.android
            .package
            .clone()
            .unwrap_or_else(|| default_identifier(&self.name))
    }

    pub fn android_version_code(&self) -> u32 {
        self.android.version_code.unwrap_or(1)
    }

    fn problems(&self) -> Vec<String> {
        let mut problems = Vec::new();
        let mut check = |valid: bool, message: String| {
            if !valid {
                problems.push(message);
            }
        };
        check(
            is_name(&self.name),
            format!(
                "`name` must start with a letter and hold only letters and digits. Got `{}`.",
                self.name
            ),
        );
        check(
            !is_reserved_name(&self.name),
            format!(
                "`name` must not be the name of a framework the app uses. Got `{}`.",
                self.name
            ),
        );
        if let Some(display_name) = &self.display_name {
            check(
                !display_name.trim().is_empty() && !display_name.chars().any(char::is_control),
                "`displayName` must be visible text on one line.".into(),
            );
        }
        if let Some(version) = &self.version {
            check(
                is_dotted_number(version, 3, 3),
                format!("`version` must be three numbers like `1.0.0`. Got `{version}`."),
            );
        }
        if let Some(id) = &self.ios.bundle_identifier {
            let valid = id.split('.').count() >= 2
                && id.split('.').all(|part| {
                    !part.is_empty() && part.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
                });
            check(
                valid,
                format!(
                    "`ios.bundleIdentifier` must be dot-separated letters, digits, and hyphens like `com.example.app`. Got `{id}`."
                ),
            );
        }
        if let Some(build) = &self.ios.build_number {
            check(
                is_dotted_number(build, 1, 3),
                format!(
                    "`ios.buildNumber` must be one to three numbers like `1` or `1.2.3`. Got `{build}`."
                ),
            );
        }
        if let Some(team) = &self.ios.team_id {
            check(
                team.len() == 10
                    && team
                        .chars()
                        .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit()),
                format!("`ios.teamId` must be ten uppercase letters and digits. Got `{team}`."),
            );
        }
        for scheme in self.scheme.iter().chain(&self.ios.scheme) {
            check(
                is_url_scheme(scheme),
                format!(
                    "`scheme` entries must start with a lowercase letter and hold only lowercase letters, digits, `+`, `-`, and `.`. Got `{scheme}`."
                ),
            );
        }
        check(
            self.share_receiver.max_files != Some(0),
            "`shareReceiver.maxFiles` must be 1 or more.".into(),
        );
        check(
            self.widgets.len() <= 10,
            "`widgets` must have 10 entries or fewer, the most iOS shows.".into(),
        );
        let mut names = BTreeSet::new();
        for widget in &self.widgets {
            let name = &widget.name;
            check(
                is_name(name),
                format!(
                    "`widgets` names must start with a letter and hold only letters and digits. Got `{name}`."
                ),
            );
            check(
                names.insert(name.to_ascii_lowercase()),
                format!("`widgets` has two entries named `{name}`."),
            );
            check(
                is_line(&widget.title) && widget.description.as_deref().is_none_or(is_line),
                format!(
                    "The `title` and `description` of `{name}` in `widgets` must be visible text on one line."
                ),
            );
        }
        let mut names = BTreeSet::new();
        let mut lists = BTreeMap::new();
        for intent in &self.app_intents {
            for problem in intent.problems() {
                check(false, problem);
            }
            check(
                names.insert(intent.name.to_ascii_lowercase()),
                format!("`appIntents` has two entries named `{}`.", intent.name),
            );
            for list in intent.parameters.iter().filter_map(|one| one.list.as_ref()) {
                let first = lists.entry(list.to_ascii_lowercase()).or_insert(list);
                check(
                    *first == list,
                    format!("`appIntents` spells one `list` in two ways, `{first}` and `{list}`."),
                );
            }
        }
        check(
            self.app_intents
                .iter()
                .filter(|intent| !intent.phrases.is_empty())
                .count()
                <= 10,
            "`appIntents` can have `phrases` on 10 entries, the most iOS takes.".into(),
        );
        if let Some(updates) = &self.updates {
            let host = updates.url.strip_prefix("https://");
            // A server on the same machine, to try updates in a simulator.
            let local = updates.url.strip_prefix("http://localhost");
            check(
                host.is_some_and(|host| host.starts_with(|c: char| c.is_ascii_alphanumeric()))
                    || local.is_some_and(|rest| rest.is_empty() || rest.starts_with([':', '/'])),
                format!(
                    "`updates.url` must be an `https://` address. Got `{}`.",
                    updates.url
                ),
            );
            check(
                is_public_key(&updates.public_key),
                "`updates.publicKey` must be the key that `npx crosstive updates key` prints."
                    .into(),
            );
            check(
                Updates::is_channel(updates.channel()),
                format!(
                    "`updates.channel` must hold only letters, digits, `-`, and `_`. Got `{}`.",
                    updates.channel()
                ),
            );
        }
        for (field, path) in self.files() {
            check(
                is_relative_path(path),
                format!(
                    "`{field}` must be a path inside the app, like `assets/icon.png`. Got `{path}`."
                ),
            );
        }
        if let Some(splash) = &self.splash {
            check(
                is_color(&splash.background_color),
                format!(
                    "`splash.backgroundColor` must be a color like `#1E90FF`. Got `{}`.",
                    splash.background_color
                ),
            );
            check(
                splash.image_width.is_none() || splash.image.is_some(),
                "`splash.imageWidth` needs `splash.image`.".into(),
            );
            check(
                splash.image_width != Some(0),
                "`splash.imageWidth` must be 1 or more.".into(),
            );
            if let Some(dark) = &splash.dark {
                check(
                    is_color(&dark.background_color),
                    format!(
                        "`splash.dark.backgroundColor` must be a color like `#1E90FF`. Got `{}`.",
                        dark.background_color
                    ),
                );
            }
        }
        for (field, entries) in [
            ("ios.infoPlist", &self.ios.info_plist),
            ("ios.entitlements", &self.ios.entitlements),
        ] {
            for (key, value) in entries {
                check(
                    is_plist_key(key),
                    format!(
                        "`{field}` key `{key}` must hold only letters, digits, `_`, `-`, and `.`."
                    ),
                );
                let problem = plist_problem(value);
                check(
                    problem.is_none(),
                    format!("`{field}.{key}` {}", problem.unwrap_or_default()),
                );
            }
        }
        check(
            self.ios.static_pods.is_empty() || self.ios.use_frameworks.is_some(),
            "`ios.staticPods` needs `ios.useFrameworks`.".into(),
        );
        for pod in &self.ios.static_pods {
            check(
                !pod.is_empty()
                    && pod
                        .chars()
                        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '+' | '.')),
                format!("`ios.staticPods` entries must be pod names. Got `{pod}`."),
            );
        }
        for (name, value) in &self.ios.podfile_variables {
            check(
                is_identifier(name),
                format!(
                    "`ios.podfileVariables` key `{name}` must hold only letters, digits, and `_`, and not start with a digit."
                ),
            );
            if let PodfileValue::Text(text) = value {
                check(
                    is_plain_text(text),
                    format!("`ios.podfileVariables.{name}` {PLAIN_TEXT}"),
                );
            }
        }
        for font in &self.fonts {
            check(
                is_font_file(font),
                format!(
                    "`fonts` entries must be `.ttf` or `.otf` files named with letters, digits, `-`, and `_`. Got `{font}`."
                ),
            );
        }
        for language in self.locales.keys() {
            check(
                language.split('-').all(|part| {
                    (1..=8).contains(&part.len()) && part.chars().all(|c| c.is_ascii_alphanumeric())
                }) && language.starts_with(|c: char| c.is_ascii_lowercase()),
                format!(
                    "`locales` key `{language}` must be a language tag like `ko` or `zh-Hans`."
                ),
            );
        }
        for file in self.ios.files.iter().chain(&self.android.files) {
            let name = file_name(file);
            check(
                name != "Info.plist"
                    && !name.ends_with(".entitlements")
                    && !name.ends_with(".swift"),
                format!("`{name}` is part of the app template and cannot be copied in."),
            );
        }
        check(
            !self
                .android
                .files
                .iter()
                .any(|file| file_name(file) == "build.gradle"),
            "`build.gradle` is part of the app template and cannot be copied in.".into(),
        );
        for (field, files) in [
            ("fonts", &self.fonts),
            ("ios.files", &self.ios.files),
            ("android.files", &self.android.files),
        ] {
            let mut names: Vec<&str> = files.iter().map(|file| file_name(file)).collect();
            names.sort_unstable();
            names.dedup();
            check(
                names.len() == files.len(),
                format!("`{field}` lists two files with the same name."),
            );
        }
        if let Some(package) = &self.android.package {
            let valid = package.split('.').count() >= 2
                && package.split('.').all(|part| {
                    part.starts_with(|c: char| c.is_ascii_lowercase())
                        && part
                            .chars()
                            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_')
                });
            check(
                valid,
                format!(
                    "`android.package` must be lowercase dot-separated names like `com.example.app`. Got `{package}`."
                ),
            );
            let keyword = package.split('.').find(|part| is_java_keyword(part));
            check(
                keyword.is_none(),
                format!(
                    "`android.package` must not contain `{}`, a word Java reserves. Got `{package}`.",
                    keyword.unwrap_or_default()
                ),
            );
        }
        check(
            self.android.version_code != Some(0),
            "`android.versionCode` must be 1 or more.".into(),
        );
        check(
            self.android.version_code.unwrap_or(1) <= MAX_VERSION_CODE,
            format!("`android.versionCode` must be {MAX_VERSION_CODE} or less."),
        );
        if let Some(icon) = &self.ios.icon {
            check(
                icon.ends_with(".icon"),
                format!(
                    "`ios.icon` must be an Icon Composer file, like `assets/app.icon`. Got `{icon}`. A PNG goes in `icon`."
                ),
            );
        }
        if let Some(icon) = &self.android.adaptive_icon {
            let problem = icon.background_problem("android.adaptiveIcon");
            check(problem.is_none(), problem.unwrap_or_default());
        }
        for (name, alternate) in &self.alternate_icons {
            // Android takes no other letters for its resources, and `AppIcon` is the usual icon on iOS.
            let valid = name.starts_with(|c: char| c.is_ascii_lowercase())
                && name
                    .chars()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit())
                && name != "appicon";
            check(
                valid,
                format!(
                    "`alternateIcons` names must be lowercase letters and digits, start with a letter, and not be `appicon`. Got `{name}`."
                ),
            );
            if let Some(icon) = &alternate.adaptive_icon {
                let problem =
                    icon.background_problem(&format!("alternateIcons.{name}.adaptiveIcon"));
                check(problem.is_none(), problem.unwrap_or_default());
            }
        }
        for permission in &self.android.permissions {
            check(
                is_java_name(permission, false),
                format!(
                    "`android.permissions` entries must be names like `android.permission.CAMERA`. Got `{permission}`."
                ),
            );
        }
        for (name, value) in &self.android.meta_data {
            check(
                is_plist_key(name),
                format!(
                    "`android.metaData` key `{name}` must hold only letters, digits, `.`, `_`, and `-`."
                ),
            );
            check(
                !value.is_empty() && !value.chars().any(char::is_control),
                format!("`android.metaData.{name}` must be text on one line."),
            );
        }
        for plugin in &self.android.gradle_plugins {
            check(
                is_java_name(&plugin.id, true),
                format!(
                    "`android.gradlePlugins` id must be a dotted name like `com.google.gms.google-services`. Got `{}`.",
                    plugin.id
                ),
            );
            let parts: Vec<&str> = plugin.classpath.split(':').collect();
            check(
                parts.len() == 3
                    && parts.iter().all(|part| {
                        !part.is_empty()
                            && part
                                .chars()
                                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
                    }),
                format!(
                    "`android.gradlePlugins` classpath must be `group:artifact:version`. Got `{}`.",
                    plugin.classpath
                ),
            );
        }
        for repository in &self.android.maven_repositories {
            let valid = match repository.split_once("://") {
                Some((scheme, _)) => scheme == "https",
                None => is_relative_path(repository),
            };
            check(
                valid && is_plain_text(repository),
                format!(
                    "`android.mavenRepositories` entries must be `https://` URLs or paths inside the app. Got `{repository}`."
                ),
            );
        }
        for (name, value) in &self.android.gradle_properties {
            check(
                !name.is_empty()
                    && name
                        .chars()
                        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.')),
                format!(
                    "`android.gradleProperties` key `{name}` must hold only letters, digits, `_`, `-`, and `.`."
                ),
            );
            check(
                name != "newArchEnabled",
                "`android.gradleProperties.newArchEnabled` cannot change: Crosstive needs the New Architecture.".into(),
            );
            check(
                !value.chars().any(char::is_control),
                format!("`android.gradleProperties.{name}` must be text on one line."),
            );
        }
        for (name, value) in &self.android.values {
            check(
                is_identifier(name) && !is_java_keyword(name),
                format!(
                    "`android.values` key `{name}` must hold only letters, digits, and `_`, and not start with a digit."
                ),
            );
            check(
                !["app_name", "applicationId", "usesCleartextTraffic"].contains(&name.as_str()),
                format!(
                    "`android.values.{name}` is set by the app template and cannot be replaced."
                ),
            );
            // An empty value builds an app whose module reports that it is not set.
            check(
                value.is_empty() || is_plain_text(value),
                format!("`android.values.{name}` {PLAIN_TEXT}"),
            );
        }
        if let Some(signing) = &self.android.signing {
            for (field, name) in [
                ("storeFile", &signing.store_file),
                ("storePassword", &signing.store_password),
                ("keyAlias", &signing.key_alias),
                ("keyPassword", &signing.key_password),
            ] {
                // The value is not repeated: it may be the password itself.
                check(
                    is_identifier(name),
                    format!(
                        "`android.signing.{field}` must be the name of an environment variable, not its value."
                    ),
                );
            }
        }
        problems
    }

    /// Every path the config names, with the field it is in.
    pub fn files(&self) -> Vec<(&'static str, &str)> {
        let mut files = Vec::new();
        if let Some(icon) = &self.icon {
            files.push(("icon", icon.as_str()));
        }
        for alternate in self.alternate_icons.values() {
            files.push(("alternateIcons", alternate.icon.as_str()));
            let images = alternate
                .adaptive_icon
                .iter()
                .flat_map(AdaptiveIcon::images);
            files.extend(images.map(|(_, path)| ("alternateIcons", path)));
        }
        if let Some(image) = self
            .splash
            .as_ref()
            .and_then(|splash| splash.image.as_deref())
        {
            files.push(("splash.image", image));
        }
        files.extend(self.ios.icon.iter().map(|icon| ("ios.icon", icon.as_str())));
        let images = self
            .android
            .adaptive_icon
            .iter()
            .flat_map(AdaptiveIcon::images);
        files.extend(images.map(|(_, path)| ("android.adaptiveIcon", path)));
        files.extend(self.fonts.iter().map(|file| ("fonts", file.as_str())));
        files.extend(self.locales.values().map(|file| ("locales", file.as_str())));
        files.extend(
            self.ios
                .files
                .iter()
                .map(|file| ("ios.files", file.as_str())),
        );
        files.extend(
            self.android
                .files
                .iter()
                .map(|file| ("android.files", file.as_str())),
        );
        files
    }
}

const ENV_OPEN: &str = "${env.";

/// The environment variable `name`, for [`Config::parse`].
pub fn environment(name: &str) -> Option<String> {
    std::env::var(name).ok()
}

/// Replaces each `${env.NAME}` in the texts of `value`.
fn expand(value: &mut Value, env: &impl Fn(&str) -> Option<String>) -> Result<(), String> {
    match value {
        Value::String(text) => {
            let mut rest = text.as_str();
            let mut expanded = String::new();
            while let Some(at) = rest.find(ENV_OPEN) {
                let (before, after) = (&rest[..at], &rest[at + ENV_OPEN.len()..]);
                let name = after.split('}').next().unwrap_or_default();
                if after.len() == name.len() || !is_identifier(name) {
                    return Err(format!("`{text}` must name a variable as `${{env.NAME}}`."));
                }
                let found = env(name).filter(|found| !found.is_empty()).ok_or_else(|| {
                    format!("`{text}` needs the environment variable `{name}`, which is not set.")
                })?;
                expanded.push_str(before);
                expanded.push_str(&found);
                rest = &after[name.len() + 1..];
            }
            expanded.push_str(rest);
            *text = expanded;
            Ok(())
        }
        Value::Array(items) => items.iter_mut().try_for_each(|item| expand(item, env)),
        Value::Object(entries) => entries.values_mut().try_for_each(|item| expand(item, env)),
        _ => Ok(()),
    }
}

/// Letters, digits, and `_`, not starting with a digit.
pub fn is_identifier(name: &str) -> bool {
    name.starts_with(|c: char| c.is_ascii_alphabetic() || c == '_')
        && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
}

pub const PLAIN_TEXT: &str =
    "must be text on one line without quotes, `\\`, `$`, `<`, `>`, or `&`.";

/// Text that Ruby, Groovy, and an Android resource all read as it is written.
pub fn is_plain_text(text: &str) -> bool {
    !text.is_empty()
        && !text.starts_with(['@', '?'])
        && !text
            .chars()
            .any(|c| c.is_control() || matches!(c, '\'' | '"' | '\\' | '$' | '<' | '>' | '&'))
}

/// Whether `path` names a font file whose stem can be a `fontFamily`.
pub fn is_font_file(path: &str) -> bool {
    path.strip_suffix(".ttf")
        .or_else(|| path.strip_suffix(".otf"))
        .map(file_name)
        .is_some_and(|stem| {
            !stem.is_empty()
                && stem
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'))
        })
}

/// The last part of a `/`-separated path.
pub fn file_name(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path)
}

/// `#RRGGBB`.
pub fn is_color(text: &str) -> bool {
    text.len() == 7 && text.starts_with('#') && text[1..].chars().all(|c| c.is_ascii_hexdigit())
}

/// A path below the app directory: relative, with no `..`, `.`, or empty part.
pub fn is_relative_path(path: &str) -> bool {
    !path.is_empty()
        && !path.starts_with('/')
        && !path.contains('\\')
        && path
            .split('/')
            .all(|part| !part.is_empty() && part != "." && part != "..")
}

/// RFC 3986 scheme, lowercase as both platforms compare it.
pub fn is_url_scheme(scheme: &str) -> bool {
    scheme.starts_with(|c: char| c.is_ascii_lowercase())
        && scheme
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, '+' | '-' | '.'))
}

/// `com.example.NAME`: two or more dot-separated parts of letters, digits,
/// and `_`, and `-` when `hyphens` is set.
fn is_java_name(name: &str, hyphens: bool) -> bool {
    name.split('.').count() >= 2
        && name.split('.').all(|part| {
            !part.is_empty()
                && part
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || c == '_' || (hyphens && c == '-'))
        })
}

/// A key of `Info.plist` or an entitlements file, such as
/// `com.apple.developer.associated-domains`, or the name of a `<meta-data>`.
pub fn is_plist_key(key: &str) -> bool {
    !key.is_empty()
        && key
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.'))
}

/// Why `value` has no property-list form, if it has none.
pub fn plist_problem(value: &Value) -> Option<String> {
    match value {
        Value::Null => Some("must not be `null`.".into()),
        Value::String(text) if text.trim().is_empty() => Some("must not be empty.".into()),
        Value::Array(items) => items.iter().find_map(plist_problem),
        Value::Object(entries) => entries.iter().find_map(|(key, value)| {
            if key.is_empty() {
                Some("has an empty key.".into())
            } else {
                plist_problem(value)
            }
        }),
        _ => None,
    }
}

/// Starts with a letter; letters and digits only.
pub fn is_name(name: &str) -> bool {
    name.starts_with(|c: char| c.is_ascii_alphabetic())
        && name.chars().all(|c| c.is_ascii_alphanumeric())
}

/// The base64 of a P-256 public key in DER form, as `updates key` prints it.
fn is_public_key(text: &str) -> bool {
    use base64ct::Encoding;
    use p256::pkcs8::DecodePublicKey;
    base64ct::Base64::decode_vec(text)
        .is_ok_and(|der| p256::PublicKey::from_public_key_der(&der).is_ok())
}

fn is_dotted_number(text: &str, min: usize, max: usize) -> bool {
    let parts: Vec<&str> = text.split('.').collect();
    (min..=max).contains(&parts.len())
        && parts
            .iter()
            .all(|part| !part.is_empty() && part.chars().all(|c| c.is_ascii_digit()))
}

/// The largest version code Google Play accepts.
const MAX_VERSION_CODE: u32 = 2_100_000_000;

/// Whether the app's Swift module would hide one its own sources import.
pub fn is_reserved_name(name: &str) -> bool {
    [
        "Crosstive",
        "Foundation",
        "Pods",
        "React",
        "ReactAppDependencyProvider",
        "Swift",
        "UIKit",
    ]
    .iter()
    .any(|reserved| reserved.eq_ignore_ascii_case(name))
}

/// Words that cannot be a part of a Java package name. Kotlin's own are
/// quoted in the Kotlin sources instead.
fn is_java_keyword(word: &str) -> bool {
    [
        "abstract",
        "assert",
        "boolean",
        "break",
        "byte",
        "case",
        "catch",
        "char",
        "class",
        "const",
        "continue",
        "default",
        "do",
        "double",
        "else",
        "enum",
        "extends",
        "false",
        "final",
        "finally",
        "float",
        "for",
        "goto",
        "if",
        "implements",
        "import",
        "instanceof",
        "int",
        "interface",
        "long",
        "native",
        "new",
        "null",
        "package",
        "private",
        "protected",
        "public",
        "return",
        "short",
        "static",
        "strictfp",
        "super",
        "switch",
        "synchronized",
        "this",
        "throw",
        "throws",
        "transient",
        "true",
        "try",
        "void",
        "volatile",
        "while",
        "_",
    ]
    .contains(&word)
}

/// `MyApp` → `com.example.myapp`, valid on both platforms.
fn default_identifier(name: &str) -> String {
    let name = name.to_ascii_lowercase();
    let suffix = if is_java_keyword(&name) { "app" } else { "" };
    format!("com.example.{name}{suffix}")
}

/// `updates` in the JSON Schema.
fn updates_schema() -> Value {
    json!({
        "type": "object",
        "properties": {
            "url": {
                "type": "string",
                "pattern": "^(https://[A-Za-z0-9]|http://localhost([:/]|$))",
                "description": "Where you upload what `crosstive updates export` writes. Installed apps keep it, so do not change it lightly."
            },
            "publicKey": {
                "type": "string",
                "description": "What `crosstive updates key` prints. The app takes only updates signed with the private key that belongs to it."
            },
            "channel": {
                "type": "string",
                "pattern": "^[A-Za-z0-9_-]{1,64}$",
                "default": "production",
                "description": "The line of updates the app follows."
            },
            "automatic": {
                "type": "boolean",
                "default": true,
                "description": "Whether the app looks for updates by itself, when it opens."
            }
        },
        "required": ["url", "publicKey"],
        "additionalProperties": false,
        "description": "Where the app gets new JavaScript from without a store release, with `@crosstive/updates`."
    })
}

/// `widgets` in the JSON Schema.
fn widgets_schema() -> Value {
    json!({
        "type": "array",
        "items": {
            "type": "object",
            "properties": {
                "name": {
                    "type": "string",
                    "pattern": "^[A-Za-z][A-Za-z0-9]*$",
                    "description": "What the app calls it in `Widgets.show`. Widgets on people's screens keep it, so do not change it."
                },
                "title": {
                    "type": "string",
                    "description": "What people see where they pick a widget."
                },
                "description": {
                    "type": "string",
                    "description": "A sentence below the title."
                },
                "sizes": {
                    "type": "array",
                    "items": { "enum": ["small", "medium", "large", "extra-large", "lock-circle", "lock-rectangle", "lock-line"] },
                    "minItems": 1,
                    "uniqueItems": true,
                    "default": ["small", "medium"],
                    "description": "The sizes it comes in. Android starts with the first of `small`, `medium`, and `large`, and has no other."
                }
            },
            "required": ["name", "title"],
            "additionalProperties": false
        },
        "maxItems": 10,
        "description": "Widgets for the Home Screen and the Lock Screen, which `@crosstive/widgets` fills."
    })
}

/// `ios` in the JSON Schema.
fn ios_schema(path: &Value, scheme: &Value) -> Value {
    let plist = json!({
        "type": "object",
        "propertyNames": { "pattern": "^[A-Za-z0-9_.-]+$" },
        "additionalProperties": { "type": ["string", "number", "boolean", "array", "object"] }
    });
    json!({
        "type": "object",
        "properties": {
            "bundleIdentifier": {
                "type": "string",
                "pattern": "^[A-Za-z0-9-]+(\\.[A-Za-z0-9-]+)+$",
                "description": "Default: `com.example.<name in lowercase>`."
            },
            "buildNumber": {
                "type": "string",
                "pattern": "^[0-9]+(\\.[0-9]+){0,2}$",
                "default": "1",
                "description": "`CFBundleVersion`."
            },
            "icon": {
                "allOf": [path, { "pattern": "\\.icon$" }],
                "description": "Icon Composer file, drawn instead of `icon` on every iOS version."
            },
            "teamId": {
                "type": "string",
                "pattern": "^[A-Z0-9]{10}$",
                "description": "The Apple Developer team that signs the app."
            },
            "scheme": {
                "allOf": [scheme],
                "description": "URL schemes added to `scheme` on iOS only, such as a sign-in SDK's."
            },
            "infoPlist": {
                "allOf": [plist],
                "description": "Entries added to `Info.plist`. A key an installed module requires, such as `NSFaceIDUsageDescription`, must be set here as text."
            },
            "entitlements": {
                "allOf": [plist],
                "description": "Entries of the app's `.entitlements` file, such as `aps-environment`."
            },
            "files": {
                "type": "array",
                "items": path,
                "description": "Files copied into the app bundle, such as `GoogleService-Info.plist`."
            },
            "packageManager": {
                "enum": ["swiftpm", "cocoapods"],
                "description": "What builds the app's native libraries. Unset: `swiftpm`, and `cocoapods` for an app on react-native-tvos, which has no SwiftPM build. Set `cocoapods` when an installed library ships no `Package.swift`."
            },
            "useFrameworks": {
                "enum": ["dynamic", "static"],
                "description": "With CocoaPods: builds pods as frameworks with this linkage. Unset: static libraries."
            },
            "staticPods": {
                "type": "array",
                "items": { "type": "string" },
                "description": "With CocoaPods: pods that stay static libraries under `useFrameworks`."
            },
            "podfileVariables": {
                "type": "object",
                "propertyNames": { "pattern": IDENTIFIER },
                "additionalProperties": { "type": ["boolean", "string"] },
                "description": "With CocoaPods: Ruby globals an installed library's podspec reads, named without the `$`."
            }
        },
        "additionalProperties": false
    })
}

/// An `adaptiveIcon` in the JSON Schema.
fn adaptive_icon_schema(path: &Value, color: &Value) -> Value {
    json!({
        "type": "object",
        "properties": {
            "foregroundImage": {
                "allOf": [path],
                "description": "Square PNG, at least 432 pixels wide; the middle two thirds stay visible."
            },
            "backgroundColor": {
                "allOf": [color],
                "description": "`#RRGGBB`. Needed without `backgroundImage`, which is drawn on it."
            },
            "backgroundImage": {
                "allOf": [path],
                "description": "Square PNG, at least 432 pixels wide, drawn behind `foregroundImage`."
            },
            "monochromeImage": {
                "allOf": [path],
                "description": "Square PNG, at least 432 pixels wide, with a transparent background. Android 13 and later draw its shape in the colors of the user's theme."
            }
        },
        "required": ["foregroundImage"],
        "anyOf": [{ "required": ["backgroundColor"] }, { "required": ["backgroundImage"] }],
        "additionalProperties": false,
        "description": "The icon Android 8 and later draw in the launcher's shape."
    })
}

/// `android` in the JSON Schema.
fn android_schema(path: &Value, color: &Value) -> Value {
    let variable = json!({ "type": "string", "pattern": IDENTIFIER });
    json!({
        "type": "object",
        "properties": {
            "package": {
                "type": "string",
                "pattern": "^[a-z][a-z0-9_]*(\\.[a-z][a-z0-9_]*)+$",
                "description": "`applicationId` and `namespace`. Default: `com.example.<name in lowercase>`."
            },
            "versionCode": {
                "type": "integer",
                "minimum": 1,
                "default": 1
            },
            "adaptiveIcon": adaptive_icon_schema(path, color),
            "permissions": {
                "type": "array",
                "items": { "type": "string" },
                "description": "Permissions added beside the ones installed modules require."
            },
            "metaData": {
                "type": "object",
                "additionalProperties": { "type": "string", "minLength": 1 },
                "description": "`<meta-data>` entries of the `<application>` element."
            },
            "files": {
                "type": "array",
                "items": path,
                "description": "Files copied into `android/app/`, such as `google-services.json`."
            },
            "gradlePlugins": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "id": { "type": "string" },
                        "classpath": { "type": "string", "pattern": "^[^:]+:[^:]+:[^:]+$" }
                    },
                    "required": ["id", "classpath"],
                    "additionalProperties": false
                },
                "description": "Gradle plugins applied to the app, with the `group:artifact:version` that provides each."
            },
            "mavenRepositories": {
                "type": "array",
                "items": { "type": "string" },
                "description": "Maven repositories of installed libraries: `https://` URLs, or paths inside the app."
            },
            "gradleProperties": {
                "type": "object",
                "propertyNames": { "pattern": "^[A-Za-z0-9_.-]+$" },
                "additionalProperties": { "type": "string" },
                "description": "Lines of `gradle.properties`, added to or replacing the template's."
            },
            "values": {
                "type": "object",
                "propertyNames": { "pattern": IDENTIFIER },
                "additionalProperties": { "type": "string" },
                "description": "Each is a string resource, and `${name}` in `native/android/AndroidManifest.xml`."
            },
            "minify": {
                "type": "boolean",
                "default": false,
                "description": "Shrinks release builds with R8."
            },
            "signing": {
                "type": "object",
                "properties": {
                    "storeFile": { "allOf": [variable], "description": "Holds the path of the keystore, absolute or inside the app." },
                    "storePassword": variable,
                    "keyAlias": variable,
                    "keyPassword": variable
                },
                "required": ["storeFile", "storePassword", "keyAlias", "keyPassword"],
                "additionalProperties": false,
                "description": "Names of the environment variables that hold the release key. While the `storeFile` one is not set, release builds use the debug key, which stores refuse."
            }
        },
        "additionalProperties": false
    })
}

/// `appIntents` in the JSON Schema.
fn app_intents_schema() -> Value {
    let parameter = json!({
        "type": "object",
        "properties": {
            "name": {
                "type": "string",
                "pattern": "^[A-Za-z][A-Za-z0-9]*$",
                "description": "Its name in `values`."
            },
            "title": { "type": "string", "description": "What people see." },
            "type": {
                "enum": ["text", "number", "boolean", "date", "choice"],
                "description": "What it holds."
            },
            "list": {
                "type": "string",
                "pattern": "^[A-Za-z][A-Za-z0-9]*$",
                "description": "For a `choice`, the list to choose from, which `AppIntents.setChoices` fills."
            },
            "question": {
                "type": "string",
                "description": "What Siri asks when it is missing."
            },
            "optional": {
                "type": "boolean",
                "default": false,
                "description": "Whether the intent goes on without it."
            }
        },
        "required": ["name", "title", "type"],
        "additionalProperties": false
    });
    json!({
        "type": "array",
        "items": {
            "type": "object",
            "properties": {
                "name": {
                    "type": "string",
                    "pattern": "^[A-Za-z][A-Za-z0-9]*$",
                    "description": "What the app calls it in `AppIntents.onAsked`. People's shortcuts keep it, so do not change it."
                },
                "title": {
                    "type": "string",
                    "description": "What people see in Shortcuts and Spotlight."
                },
                "description": {
                    "type": "string",
                    "description": "A sentence below the title."
                },
                "phrases": {
                    "type": "array",
                    "items": { "type": "string", "pattern": "\\{app\\}" },
                    "description": "What people say to Siri. Each has `{app}` for the app's name, and can have one parameter of the type `choice`, such as `{drink}`."
                },
                "symbol": {
                    "type": "string",
                    "default": "app",
                    "description": "The SF Symbol beside it."
                },
                "opensApp": {
                    "type": "boolean",
                    "default": false,
                    "description": "Whether it opens the app instead of answering."
                },
                "summary": {
                    "type": "string",
                    "description": "The line that Shortcuts shows, with parameters in it, such as `Order {drink}`."
                },
                "parameters": {
                    "type": "array",
                    "items": parameter,
                    "description": "What the intent asks for."
                }
            },
            "required": ["name", "title"],
            "additionalProperties": false
        },
        "description": "What people can ask the app for in Siri, Shortcuts, and Spotlight on iOS, which `@crosstive/app-intents` answers."
    })
}

/// JSON Schema of `crosstive.json`. [`Config::parse`] is the validator; a
/// test keeps the two in step.
pub fn schema() -> Value {
    let color = json!({ "type": "string", "pattern": "^#[0-9A-Fa-f]{6}$" });
    let path = json!({ "type": "string", "pattern": "^[^/\\\\][^\\\\]*$" });
    let scheme = json!({
        "type": "array",
        "items": { "type": "string", "pattern": "^[a-z][a-z0-9+.-]*$" }
    });
    let mut schema = json!({
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "title": FILE,
        "description": "What `crosstive build` and `crosstive run` need to know about an app. Any text may hold `${env.NAME}`, the environment variable `NAME`.",
        "type": "object",
        "properties": {
            "name": {
                "type": "string",
                "pattern": "^[A-Za-z][A-Za-z0-9]*$",
                "description": "Name of the Xcode project, the scheme, and the component `index.js` registers."
            },
            "displayName": {
                "type": "string",
                "description": "Name shown under the app icon. Default: `name`."
            },
            "version": {
                "type": "string",
                "pattern": "^[0-9]+\\.[0-9]+\\.[0-9]+$",
                "default": "1.0.0",
                "description": "Version users see: `CFBundleShortVersionString` and `versionName`."
            },
            "scheme": {
                "allOf": [scheme],
                "description": "URL schemes that open the app, such as `myapp` for `myapp://`."
            },
            "orientation": {
                "enum": ["default", "portrait", "landscape"],
                "description": "Orientations on phones. `default` is portrait and both landscapes. Unset: portrait on iOS, any on Android."
            },
            "icon": {
                "allOf": [path],
                "description": "Square PNG, at least 1024 pixels wide, relative to the app. iOS gets it without transparency, on white."
            },
            "shareReceiver": {
                "type": "object",
                "properties": {
                    "types": {
                        "type": "array",
                        "items": { "enum": ["image", "video", "link", "text", "file"] },
                        "minItems": 1,
                        "uniqueItems": true,
                        "description": "What puts the app in the share sheet. `file` is any other file. Unset: all."
                    },
                    "maxFiles": {
                        "type": "integer",
                        "minimum": 1,
                        "default": 10,
                        "description": "The most files in one share. Android has no limit but `1`."
                    }
                },
                "additionalProperties": false,
                "description": "What other apps can share to this one, with `@crosstive/share-receiver`."
            },
            "widgets": widgets_schema(),
            "appIntents": app_intents_schema(),
            "updates": updates_schema(),
            "alternateIcons": {
                "type": "object",
                "propertyNames": { "pattern": "^(?!appicon$)[a-z][a-z0-9]*$" },
                "additionalProperties": {
                    "type": "object",
                    "properties": {
                        "icon": {
                            "allOf": [path],
                            "description": "Square PNG, at least 1024 pixels wide, relative to the app."
                        },
                        "adaptiveIcon": adaptive_icon_schema(&path, &color)
                    },
                    "required": ["icon"],
                    "additionalProperties": false
                },
                "description": "Icons the app can change to with `@crosstive/app-icon`, by name."
            },
            "splash": {
                "type": "object",
                "properties": {
                    "backgroundColor": { "allOf": [color], "description": "`#RRGGBB`." },
                    "image": { "allOf": [path], "description": "PNG drawn in the middle." },
                    "imageWidth": {
                        "type": "integer",
                        "minimum": 1,
                        "default": 200,
                        "description": "Width of the image in points (iOS) and dp (Android)."
                    },
                    "dark": {
                        "type": "object",
                        "properties": {
                            "backgroundColor": { "allOf": [color], "description": "`#RRGGBB`." }
                        },
                        "required": ["backgroundColor"],
                        "additionalProperties": false,
                        "description": "What changes while the phone is in dark mode."
                    }
                },
                "required": ["backgroundColor"],
                "additionalProperties": false,
                "description": "What the system shows while the app starts."
            },
            "fonts": {
                "type": "array",
                "items": path,
                "description": "`.ttf` and `.otf` files, each named after the font's PostScript name, which is then its `fontFamily`."
            },
            "locales": {
                "type": "object",
                "propertyNames": { "pattern": "^[a-z][A-Za-z0-9]*(-[A-Za-z0-9]+)*$" },
                "additionalProperties": path,
                "description": "Language tag to a JSON file of translated `Info.plist` texts. `CFBundleDisplayName` also translates the name under the Android icon."
            },
            "ios": ios_schema(&path, &scheme),
            "android": android_schema(&path, &color),
            "web": {
                "type": "object",
                "properties": {
                    "output": {
                        "enum": ["single", "static", "server"],
                        "default": "single",
                        "description": "What `web/dist/` holds. `single`: one page that draws every screen in the browser. `static`: an HTML file for each page. `server`: files for `web/server.mjs`, which renders the page of each request. The last two need `@crosstive/router`."
                    }
                },
                "additionalProperties": false
            }
        },
        "required": ["name"],
        "additionalProperties": false
    });
    accept_variables(&mut schema);
    schema
}

const IDENTIFIER: &str = "^[A-Za-z_][A-Za-z0-9_]*$";

/// Lets every text value with a pattern hold `${env.NAME}` instead.
fn accept_variables(schema: &mut Value) {
    match schema {
        Value::Object(entries) => {
            if entries.get("type") == Some(&json!("string"))
                && let Some(Value::String(pattern)) = entries.get_mut("pattern")
            {
                pattern.push_str(r"|\$\{env\.[A-Za-z_][A-Za-z0-9_]*\}");
            }
            entries.values_mut().for_each(accept_variables);
        }
        Value::Array(items) => items.iter_mut().for_each(accept_variables),
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(text: &str) -> Result<Config, Problem> {
        Config::parse(text, |name| (name == "KEY").then(|| "abc".to_owned()))
    }

    const FULL: &str = r##"{
  "name": "MyApp",
  "displayName": "My App",
  "version": "1.2.3",
  "scheme": [
    "myapp"
  ],
  "orientation": "portrait",
  "icon": "assets/icon.png",
  "alternateIcons": {
    "dark": {
      "icon": "assets/icon-dark.png",
      "adaptiveIcon": {
        "foregroundImage": "assets/adaptive-icon.png",
        "backgroundColor": "#000000"
      }
    }
  },
  "shareReceiver": {
    "types": [
      "image",
      "link"
    ],
    "maxFiles": 5
  },
  "widgets": [
    {
      "name": "Steps",
      "title": "Steps",
      "description": "How far you went today.",
      "sizes": [
        "small",
        "lock-circle"
      ]
    }
  ],
  "appIntents": [
    {
      "name": "OrderDrink",
      "title": "Order a drink",
      "description": "Orders a drink to your table.",
      "phrases": [
        "Order {drink} with {app}"
      ],
      "symbol": "cup.and.saucer",
      "opensApp": false,
      "summary": "Order {drink}",
      "parameters": [
        {
          "name": "drink",
          "title": "Drink",
          "type": "choice",
          "list": "drinks",
          "question": "Which drink?",
          "optional": false
        }
      ]
    }
  ],
  "updates": {
    "url": "https://example.com/updates",
    "publicKey": "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEExbgt4Z0KkhgxfAiUjl7lpvubymvEFVQ96DgUsnTyv3zP/Wr/3LeVsnfsRPHpySYNdVIPO6kKPzTRAw8ZPCNNA==",
    "channel": "beta",
    "automatic": false
  },
  "splash": {
    "backgroundColor": "#1E90FF",
    "image": "assets/splash.png",
    "imageWidth": 160,
    "dark": {
      "backgroundColor": "#000000"
    }
  },
  "fonts": [
    "assets/fonts/Inter-Bold.otf"
  ],
  "locales": {
    "ko": "assets/locales/ko.json"
  },
  "ios": {
    "bundleIdentifier": "dev.hyo.my-app",
    "buildNumber": "7",
    "icon": "assets/app.icon",
    "teamId": "ABCDE12345",
    "scheme": [
      "signin"
    ],
    "infoPlist": {
      "ITSAppUsesNonExemptEncryption": false,
      "NSFaceIDUsageDescription": "Confirms it is you.",
      "UIBackgroundModes": [
        "audio"
      ]
    },
    "entitlements": {
      "aps-environment": "development"
    },
    "files": [
      "firebase/GoogleService-Info.plist"
    ],
    "packageManager": "cocoapods",
    "useFrameworks": "dynamic",
    "staticPods": [
      "NitroModules"
    ],
    "podfileVariables": {
      "AdsAsStaticFramework": true,
      "Region": "eu"
    }
  },
  "android": {
    "package": "dev.hyo.my_app",
    "versionCode": 7,
    "adaptiveIcon": {
      "foregroundImage": "assets/adaptive-icon.png",
      "backgroundColor": "#FFFFFF",
      "backgroundImage": "assets/adaptive-background.png",
      "monochromeImage": "assets/adaptive-monochrome.png"
    },
    "permissions": [
      "android.permission.CAMERA"
    ],
    "metaData": {
      "com.google.android.geo.API_KEY": "key",
      "firebase_crashlytics_collection_enabled": "false"
    },
    "files": [
      "firebase/google-services.json"
    ],
    "gradlePlugins": [
      {
        "id": "com.google.gms.google-services",
        "classpath": "com.google.gms:google-services:4.4.2"
      }
    ],
    "mavenRepositories": [
      "https://maven.example.com/public/",
      "node_modules/library/android/libs"
    ],
    "gradleProperties": {
      "reactNativeArchitectures": "arm64-v8a"
    },
    "values": {
      "app_key": "abc"
    },
    "minify": true,
    "signing": {
      "storeFile": "STORE_FILE",
      "storePassword": "STORE_PASSWORD",
      "keyAlias": "KEY_ALIAS",
      "keyPassword": "KEY_PASSWORD"
    }
  },
  "web": {
    "output": "static"
  }
}
"##;

    #[test]
    fn round_trips_every_key() {
        let config = parse(FULL).unwrap();
        assert_eq!(config.to_json(), FULL);
        assert_eq!(config.display_name(), "My App");
        assert_eq!(config.android_version_code(), 7);
    }

    #[test]
    fn fills_defaults() {
        let config = parse(r#"{ "name": "MyApp" }"#).unwrap();
        assert_eq!(config.display_name(), "MyApp");
        assert_eq!(config.version(), "1.0.0");
        assert_eq!(config.ios_bundle_identifier(), "com.example.myapp");
        assert_eq!(config.ios_build_number(), "1");
        assert_eq!(config.android_package(), "com.example.myapp");
        assert_eq!(config.android_version_code(), 1);
        assert_eq!(Config::new("New").android_package(), "com.example.newapp");
    }

    #[test]
    fn a_new_config_states_its_identifiers() {
        let config = Config::new("MyApp");
        assert_eq!(parse(&config.to_json()).unwrap(), config);
        assert!(
            config
                .to_json()
                .contains("\"package\": \"com.example.myapp\"")
        );
    }

    #[test]
    fn says_what_is_wrong_in_plain_words() {
        for (text, message) in [
            (
                "",
                "The file is empty. It needs at least `{ \"name\": \"MyApp\" }`.",
            ),
            (r#"{ "name": "A""#, "The file ends before its last `}`."),
            (
                "{\n  // The app\n  \"name\": \"A\"\n}",
                "key must be a string. JSON has no comments.",
            ),
            (
                r#"{ "name": "A", "android": { "versionCode": "7" } }"#,
                "`android.versionCode` must be a whole number. Got `\"7\"`.",
            ),
            (
                r#"{ "name": "A", "scheme": "app" }"#,
                "`scheme` must be a list in `[ ]`. Got `\"app\"`.",
            ),
            (
                r#"{ "name": "A", "ios": { "bundleIdentifer": "a.b" } }"#,
                "unknown field `bundleIdentifer`. Did you mean `bundleIdentifier`?",
            ),
        ] {
            assert_eq!(parse(text).unwrap_err().message, message);
        }
        let expo = parse(r#"{ "expo": { "name": "A" } }"#).unwrap_err();
        assert!(expo.message.contains("/getting-started/from-expo"));
    }

    #[test]
    fn reports_unknown_keys_with_their_line() {
        let problem = parse("{\n  \"name\": \"A\",\n  \"plugins\": []\n}").unwrap_err();
        assert_eq!(problem.line, Some(3));
        assert!(problem.message.starts_with("unknown field `plugins`"));
    }

    #[test]
    fn rejects_values_that_break_a_rule() {
        for text in [
            r#"{}"#,
            r#"{ "name": "my-app" }"#,
            r#"{ "name": "1App" }"#,
            r#"{ "name": "A", "displayName": " " }"#,
            r#"{ "name": "A", "version": "1.0" }"#,
            r#"{ "name": "A", "ios": { "bundleIdentifier": "app" } }"#,
            r#"{ "name": "A", "ios": { "bundleIdentifier": "com.ex_ample.app" } }"#,
            r#"{ "name": "A", "ios": { "buildNumber": "1.2.3.4" } }"#,
            r#"{ "name": "A", "ios": { "infoPlist": { "NSFaceIDUsageDescription": "" } } }"#,
            r#"{ "name": "A", "ios": { "infoPlist": { "a key": "x" } } }"#,
            r#"{ "name": "A", "android": { "package": "Com.Example" } }"#,
            r#"{ "name": "A", "android": { "package": "com.1example" } }"#,
            r#"{ "name": "A", "android": { "package": "com.example.new" } }"#,
            r#"{ "name": "React" }"#,
            r#"{ "name": "A", "android": { "versionCode": 0 } }"#,
            r#"{ "name": "A", "android": { "versionCode": 2100000001 } }"#,
            r#"{ "name": "A", "android": { "files": ["gradle/build.gradle"] } }"#,
            r#"{ "name": "A", "scheme": ["My App"] }"#,
            r#"{ "name": "A", "updates": { "url": "http://example.com", "publicKey": "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEExbgt4Z0KkhgxfAiUjl7lpvubymvEFVQ96DgUsnTyv3zP/Wr/3LeVsnfsRPHpySYNdVIPO6kKPzTRAw8ZPCNNA==" } }"#,
            r#"{ "name": "A", "updates": { "url": "http://localhost.example.com", "publicKey": "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEExbgt4Z0KkhgxfAiUjl7lpvubymvEFVQ96DgUsnTyv3zP/Wr/3LeVsnfsRPHpySYNdVIPO6kKPzTRAw8ZPCNNA==" } }"#,
            r#"{ "name": "A", "updates": { "url": "https://example.com", "publicKey": "c2hvcnQ=" } }"#,
            r#"{ "name": "A", "updates": { "url": "https://example.com", "publicKey": "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEExbgt4Z0KkhgxfAiUjl7lpvubymvEFVQ96DgUsnTyv3zP/Wr/3LeVsnfsRPHpySYNdVIPO6kKPzTRAw8ZPCNNA==", "channel": "a/b" } }"#,
            r#"{ "name": "A", "orientation": "sideways" }"#,
            r#"{ "name": "A", "icon": "../icon.png" }"#,
            r#"{ "name": "A", "icon": "/icon.png" }"#,
            r#"{ "name": "A", "splash": { "backgroundColor": "blue" } }"#,
            r##"{ "name": "A", "splash": { "backgroundColor": "#000000", "imageWidth": 10 } }"##,
            r#"{ "name": "A", "ios": { "infoPlist": { "UIBackgroundModes": [null] } } }"#,
            r#"{ "name": "A", "ios": { "entitlements": { "a key": true } } }"#,
            r#"{ "name": "A", "ios": { "files": ["a/x.json", "b/x.json"] } }"#,
            r#"{ "name": "A", "ios": { "files": ["Info.plist"] } }"#,
            r#"{ "name": "A", "android": { "permissions": ["CAMERA"] } }"#,
            r#"{ "name": "A", "android": { "metaData": { "a key": "x" } } }"#,
            r##"{ "name": "A", "android": { "adaptiveIcon": { "foregroundImage": "a.png", "backgroundColor": "#fff" } } }"##,
            r#"{ "name": "A", "ios": { "icon": "a.png" } }"#,
            r#"{ "name": "A", "ios": { "icon": "../a.icon" } }"#,
            r#"{ "name": "A", "android": { "adaptiveIcon": { "foregroundImage": "a.png" } } }"#,
            r#"{ "name": "A", "android": { "adaptiveIcon": { "foregroundImage": "a.png", "backgroundImage": "/b.png" } } }"#,
            r#"{ "name": "A", "alternateIcons": { "Dark": { "icon": "a.png" } } }"#,
            r#"{ "name": "A", "alternateIcons": { "appicon": { "icon": "a.png" } } }"#,
            r##"{ "name": "A", "alternateIcons": { "dark": { "icon": "a.png", "adaptiveIcon": { "foregroundImage": "a.png", "backgroundColor": "#fff" } } } }"##,
            r#"{ "name": "A", "android": { "gradlePlugins": [{ "id": "com.x", "classpath": "com.x:y" }] } }"#,
            r#"{ "name": "A", "ios": { "teamId": "abc" } }"#,
            r#"{ "name": "A", "fonts": ["assets/Inter.woff"] }"#,
            r#"{ "name": "A", "fonts": ["a/Inter.otf", "b/Inter.otf"] }"#,
            r#"{ "name": "A", "locales": { "../ko": "ko.json" } }"#,
            r#"{ "name": "A", "android": { "values": { "app_name": "x" } } }"#,
            r#"{ "name": "A", "ios": { "staticPods": ["Nitro"] } }"#,
            r#"{ "name": "A", "ios": { "podfileVariables": { "A": "it's" } } }"#,
            r#"{ "name": "A", "android": { "mavenRepositories": ["http://example.com"] } }"#,
            r#"{ "name": "A", "android": { "mavenRepositories": ["../libs"] } }"#,
            r#"{ "name": "A", "android": { "gradleProperties": { "newArchEnabled": "false" } } }"#,
            r#"{ "name": "A", "android": { "values": { "key": "a\"b" } } }"#,
        ] {
            assert!(parse(text).is_err(), "{text}");
        }
    }

    #[test]
    fn accepts_an_empty_android_value() {
        let config = parse(r#"{ "name": "A", "android": { "values": { "sdk_key": "" } } }"#);
        assert_eq!(config.unwrap().android.values["sdk_key"], "");
    }

    #[test]
    fn replaces_environment_variables_before_checking() {
        let config = parse(r#"{ "name": "A", "ios": { "scheme": ["app${env.KEY}x"] } }"#).unwrap();
        assert_eq!(config.ios.scheme, ["appabcx"]);
        for (text, part) in [
            ("${env.OTHER}", "variable `OTHER`, which is not set"),
            ("${env.KEY", "as `${env.NAME}`"),
            ("${env.}", "as `${env.NAME}`"),
        ] {
            let text = format!(r#"{{ "name": "A", "displayName": "{text}" }}"#);
            let problem = parse(&text).unwrap_err();
            assert!(problem.message.contains(part), "{}", problem.message);
        }
    }

    #[test]
    fn never_repeats_a_password_written_as_a_variable_name() {
        let problem = parse(
            r#"{ "name": "A", "android": { "signing": { "storeFile": "F", "storePassword": "hunter-2", "keyAlias": "A", "keyPassword": "P" } } }"#,
        )
        .unwrap_err();
        assert!(!problem.message.contains("hunter"), "{}", problem.message);
    }

    /// The schema's keys are the keys serde accepts, no more and no fewer.
    #[test]
    fn schema_lists_the_keys_the_parser_accepts() {
        fn keys(schema: &Value) -> Vec<String> {
            schema["properties"]
                .as_object()
                .unwrap()
                .keys()
                .cloned()
                .collect()
        }
        let full: Value = serde_json::from_str(FULL).unwrap();
        let schema = schema();
        let top: Vec<String> = full.as_object().unwrap().keys().cloned().collect();
        assert_eq!(keys(&schema), top);
        for platform in ["splash", "ios", "android", "web"] {
            let expected: Vec<String> = full[platform]
                .as_object()
                .unwrap()
                .keys()
                .cloned()
                .collect();
            assert_eq!(keys(&schema["properties"][platform]), expected);
        }
    }
}
