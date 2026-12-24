//! The app template, embedded by `build.rs` from `packages/template`.

/// Path under `packages/template` and the file's bytes.
static FILES: &[(&str, &[u8])] = include!(concat!(env!("OUT_DIR"), "/template.rs"));

/// The Crosstive version an app depends on: `crosstive` and every module are
/// released at it. The launcher passes its own version; a binary run by
/// itself uses the one it was built with.
pub fn runtime_version() -> String {
    std::env::var("CROSSTIVE_PACKAGE_VERSION")
        .ok()
        .filter(|version| !version.is_empty())
        .unwrap_or_else(|| env!("CARGO_PKG_VERSION").to_owned())
}

/// Directory names of the implemented official modules, embedded by `build.rs`.
pub static MODULES: &[&str] = include!(concat!(env!("OUT_DIR"), "/modules.rs"));

/// The keys of `crosstive.json` an app with each of [`MODULES`] sets: the
/// table each is in, and its name.
pub static REQUIRED: &[(&str, &[(&str, &str)])] =
    include!(concat!(env!("OUT_DIR"), "/required.rs"));

/// Template files that must stay executable.
const EXECUTABLE: &[&str] = &["android/gradlew"];

/// One file to write, relative to the app directory.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Rendered {
    pub path: String,
    pub bytes: Vec<u8>,
    pub executable: bool,
}

/// Values for the `__TOKEN__` placeholders in template paths and text.
pub type Tokens = [(&'static str, String)];

/// Renders every file of `set` (`app`, or `native/<platform>`) whose path
/// starts with `prefix`. Paths keep `prefix`.
pub fn render(set: &str, prefix: &str, tokens: &Tokens) -> Vec<Rendered> {
    let root = format!("{set}/");
    FILES
        .iter()
        .filter_map(|(path, bytes)| Some((path.strip_prefix(&root)?, *bytes)))
        .filter(|(path, _)| path.starts_with(prefix))
        .map(|(path, bytes)| Rendered {
            path: replace(path, tokens),
            // Binary files (icons, the Gradle wrapper, the keystore) pass through.
            bytes: match std::str::from_utf8(bytes) {
                Ok(text) => replace(text, tokens).into_bytes(),
                Err(_) => bytes.to_vec(),
            },
            executable: EXECUTABLE.contains(&path),
        })
        .collect()
}

fn replace(text: &str, tokens: &Tokens) -> String {
    let mut text = text.to_owned();
    for (token, value) in tokens {
        text = text.replace(token, value);
    }
    text
}

pub fn exists(path: &str) -> bool {
    FILES.iter().any(|(candidate, _)| *candidate == path)
}

/// Text of one template file before rendering.
pub fn source(path: &str) -> &'static str {
    let (_, bytes) = FILES
        .iter()
        .find(|(candidate, _)| *candidate == path)
        .unwrap_or_else(|| panic!("the template has no {path}"));
    std::str::from_utf8(bytes).expect("a text template file")
}

/// `&` → `&amp;` and so on, for text inside an XML element.
pub fn xml_text(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn embeds_both_sets() {
        assert!(source("app/package.json").contains("__PACKAGE_NAME__"));
        assert!(source("native/ios/Podfile").contains("__NAME__"));
        let android = render("native", "android/", &[]);
        let gradlew = android
            .iter()
            .find(|f| f.path == "android/gradlew")
            .unwrap();
        assert!(gradlew.executable);
        assert!(android.iter().any(|f| f.path.ends_with("debug.keystore")));
    }

    #[test]
    fn replaces_tokens_in_paths_and_text() {
        let tokens = [("__NAME__", "Demo".to_owned())];
        let ios = render("native", "ios/", &tokens);
        assert!(ios.iter().any(|f| f.path == "ios/Demo/Info.plist"));
        let podfile = ios.iter().find(|f| f.path == "ios/Podfile").unwrap();
        assert!(String::from_utf8_lossy(&podfile.bytes).contains("target 'Demo'"));
    }

    #[test]
    fn escapes_xml_text() {
        assert_eq!(xml_text("Tom & <Jerry>"), "Tom &amp; &lt;Jerry&gt;");
    }
}
