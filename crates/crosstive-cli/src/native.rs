//! Pieces of a native project that `crosstive.json` settings add beyond the
//! template's tokens: resized images, property-list values, and the Xcode
//! entries of a bundled file.

use std::io::Cursor;
use std::path::Path;

use image::imageops::{self, FilterType};
use image::{ImageFormat, Rgba, RgbaImage};
use serde_json::{Value, json};

use crate::native_project::pbxproj_string;
use crate::output::Failure;

/// A PNG named by `field`, read from `path` under `root`.
pub fn load_png(root: &Path, field: &str, path: &str) -> Result<RgbaImage, Failure> {
    let file = root.join(path);
    let bytes = std::fs::read(&file).map_err(|_| {
        Failure::new(
            "CONFIG_INVALID",
            format!("`{field}` names {path}, which does not exist."),
        )
    })?;
    let image = image::load_from_memory_with_format(&bytes, ImageFormat::Png).map_err(|_| {
        Failure::new(
            "CONFIG_INVALID",
            format!("`{field}` names {path}, which is not a PNG image."),
        )
    })?;
    Ok(image.to_rgba8())
}

/// Fails unless `image` is square and at least `min` pixels wide.
pub fn require_square(image: &RgbaImage, field: &str, min: u32) -> Result<(), Failure> {
    let (width, height) = image.dimensions();
    if width != height || width < min {
        return Err(Failure::new(
            "CONFIG_INVALID",
            format!(
                "`{field}` must be a square PNG at least {min} pixels wide. Got {width}×{height}."
            ),
        ));
    }
    Ok(())
}

/// Fails when `image` has no transparent pixel: its shape would be a full square.
pub fn require_transparency(image: &RgbaImage, field: &str) -> Result<(), Failure> {
    if image.pixels().all(|pixel| pixel.0[3] == 255) {
        return Err(Failure::new(
            "CONFIG_INVALID",
            format!("`{field}` must have a transparent background: only its shape is drawn."),
        ));
    }
    Ok(())
}

/// The files of the Icon Composer file at `path` under `root`, by their path inside it.
pub fn icon_composer_file(root: &Path, path: &str) -> Result<Vec<(String, Vec<u8>)>, Failure> {
    let directory = root.join(path);
    let description = std::fs::read(directory.join("icon.json")).ok();
    if !description.is_some_and(|text| serde_json::from_slice::<Value>(&text).is_ok()) {
        return Err(Failure::new(
            "CONFIG_INVALID",
            format!("`ios.icon` names {path}, which is not an Icon Composer file."),
        ));
    }
    let mut files = Vec::new();
    add_files(&directory, "", &mut files)?;
    Ok(files)
}

/// Adds every file under `directory`, with `prefix` before its name.
fn add_files(
    directory: &Path,
    prefix: &str,
    files: &mut Vec<(String, Vec<u8>)>,
) -> Result<(), Failure> {
    let failed = |error| Failure::io(directory, &error);
    for entry in directory.read_dir().map_err(failed)? {
        let entry = entry.map_err(failed)?;
        let name = entry.file_name().to_string_lossy().into_owned();
        // Such as `.DS_Store`.
        if name.starts_with('.') {
            continue;
        }
        let path = entry.path();
        if path.is_dir() {
            add_files(&path, &format!("{prefix}{name}/"), files)?;
        } else {
            files.push((
                format!("{prefix}{name}"),
                std::fs::read(&path).map_err(failed)?,
            ));
        }
    }
    Ok(())
}

/// `image` scaled to `width`×`height` and encoded as PNG.
pub fn png(image: &RgbaImage, width: u32, height: u32) -> Vec<u8> {
    let scaled = if image.dimensions() == (width, height) {
        image.clone()
    } else {
        imageops::resize(image, width, height, FilterType::Lanczos3)
    };
    let mut bytes = Cursor::new(Vec::new());
    scaled
        .write_to(&mut bytes, ImageFormat::Png)
        .expect("a PNG encodes to memory");
    bytes.into_inner()
}

/// `image` drawn on `background`, with no transparency left. The App Store
/// refuses an app icon with an alpha channel.
pub fn opaque(image: &RgbaImage, background: [u8; 3]) -> RgbaImage {
    let mut flat = RgbaImage::from_pixel(
        image.width(),
        image.height(),
        Rgba([background[0], background[1], background[2], 255]),
    );
    imageops::overlay(&mut flat, image, 0, 0);
    flat
}

/// `image` with everything outside the inscribed circle made transparent:
/// the round launcher icon of Android 7.1.
pub fn circle(image: &RgbaImage) -> RgbaImage {
    let mut round = image.clone();
    let radius = f64::from(image.width()) / 2.0;
    for (x, y, pixel) in round.enumerate_pixels_mut() {
        let dx = f64::from(x) + 0.5 - radius;
        let dy = f64::from(y) + 0.5 - radius;
        if dx * dx + dy * dy > radius * radius {
            pixel.0[3] = 0;
        }
    }
    round
}

/// `#RRGGBB` as three bytes. The config check has already rejected any other
/// form.
pub fn rgb(color: &str) -> [u8; 3] {
    let channel = |at: usize| u8::from_str_radix(&color[at..at + 2], 16).expect("a checked color");
    [channel(1), channel(3), channel(5)]
}

/// `#RRGGBB` as the 0–1 channel values Interface Builder writes.
pub fn ib_channels(color: &str) -> [String; 3] {
    rgb(color).map(|channel| {
        let value = f64::from(channel) / 255.0;
        // Interface Builder's own precision; enough to round-trip a byte.
        let text = format!("{value:.5}");
        text.trim_end_matches('0').trim_end_matches('.').to_owned()
    })
}

/// An asset catalog color that is `light`, and `dark` in dark mode.
pub fn color_set(light: &str, dark: &str) -> String {
    let color = |text: &str| {
        let [red, green, blue] = rgb(text).map(|channel| format!("0x{channel:02X}"));
        json!({
            "color-space": "srgb",
            "components": { "alpha": "1.000", "red": red, "green": green, "blue": blue }
        })
    };
    let set = json!({
        "colors": [
            { "color": color(light), "idiom": "universal" },
            {
                "appearances": [{ "appearance": "luminosity", "value": "dark" }],
                "color": color(dark),
                "idiom": "universal"
            }
        ],
        "info": { "author": "xcode", "version": 1 }
    });
    format!("{set:#}\n")
}

/// `<key>`/value pairs at `depth` tabs, in key order.
pub fn plist_entries<'a>(
    entries: impl IntoIterator<Item = (&'a str, &'a Value)>,
    depth: usize,
) -> String {
    let tabs = "\t".repeat(depth);
    let mut text = String::new();
    for (key, value) in entries {
        text.push_str(&format!(
            "{tabs}<key>{}</key>\n{tabs}{}\n",
            crate::template::xml_text(key),
            plist_value(value, depth)
        ));
    }
    text
}

/// A whole property-list file holding one dictionary.
pub fn plist_document<'a>(entries: impl IntoIterator<Item = (&'a str, &'a Value)>) -> String {
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n<plist version=\"1.0\">\n<dict>\n{}</dict>\n</plist>\n",
        plist_entries(entries, 1)
    )
}

/// One value as property-list XML. A multi-line value starts where the
/// caller is and ends at `depth` tabs.
fn plist_value(value: &Value, depth: usize) -> String {
    let tabs = "\t".repeat(depth);
    match value {
        Value::String(text) => format!("<string>{}</string>", crate::template::xml_text(text)),
        Value::Bool(true) => "<true/>".into(),
        Value::Bool(false) => "<false/>".into(),
        Value::Number(number) if number.is_f64() => format!("<real>{number}</real>"),
        Value::Number(number) => format!("<integer>{number}</integer>"),
        Value::Array(items) => {
            let inner = "\t".repeat(depth + 1);
            let items: String = items
                .iter()
                .map(|item| format!("{inner}{}\n", plist_value(item, depth + 1)))
                .collect();
            format!("<array>\n{items}{tabs}</array>")
        }
        Value::Object(entries) => format!(
            "<dict>\n{}{tabs}</dict>",
            plist_entries(
                entries.iter().map(|(key, value)| (key.as_str(), value)),
                depth + 1
            )
        ),
        Value::Null => unreachable!("the config check rejects null"),
    }
}

/// The top-level entry of `key` in the text of a property list, up to the
/// end of its value.
pub fn plist_block<'a>(plist: &'a str, key: &str) -> Option<&'a str> {
    let start = plist.find(&format!("\n\t<key>{key}</key>\n"))? + 1;
    let value = start + plist[start..].find('\n')? + 1;
    let first = plist[value..].split_inclusive('\n').next()?;
    let end = match first.trim_end() {
        "\t<dict>" | "\t<array>" => {
            let close = first.replace('<', "</");
            value + plist[value..].find(&close)? + close.len()
        }
        _ => value + first.len(),
    };
    Some(&plist[start..end])
}

/// `texts` as an Apple `.strings` file.
pub fn strings_file<'a>(texts: impl IntoIterator<Item = (&'a String, &'a String)>) -> String {
    let quoted = |text: &str| {
        text.replace('\\', "\\\\")
            .replace('"', "\\\"")
            .replace('\n', "\\n")
    };
    texts
        .into_iter()
        .map(|(key, text)| format!("\"{}\" = \"{}\";\n", quoted(key), quoted(text)))
        .collect()
}

/// What Xcode does with a file of the app target.
#[derive(Clone, Copy)]
pub enum Phase {
    /// Copies it into the bundle.
    Resources,
    /// Compiles it.
    Sources,
}

/// `pbxproj` with the file at `path`, relative to the project, in the app's
/// group and in `phase`.
pub fn xcode_file(pbxproj: &str, phase: Phase, path: &str) -> String {
    let name = path.rsplit('/').next().unwrap_or(path);
    let id = object_id(&format!("file {name}"));
    let kind = match name.rsplit('.').next() {
        Some("plist") => "text.plist.xml",
        Some("json") => "text.json",
        Some("xml") => "text.xml",
        Some("swift") => "sourcecode.swift",
        Some("icon") => "folder.iconcomposer.icon",
        _ => "file",
    };
    let text = insert_sorted(
        pbxproj,
        "PBXFileReference",
        &format!(
            "\t\t{id} /* {name} */ = {{isa = PBXFileReference; lastKnownFileType = {kind}; name = {}; path = {}; sourceTree = \"<group>\"; }};\n",
            pbxproj_string(name),
            pbxproj_string(path)
        ),
    );
    xcode_member(&text, phase, name, &id)
}

/// `pbxproj` with `InfoPlist.strings` of each language in the app's bundle.
/// `app` is the directory of the app's files.
pub fn xcode_locales(pbxproj: &str, app: &str, languages: &[&str]) -> String {
    const NAME: &str = "InfoPlist.strings";
    let group = object_id(&format!("file {NAME}"));
    let mut text = pbxproj.to_owned();
    let mut children = String::new();
    for language in languages {
        let id = object_id(&format!("file {language}.lproj/{NAME}"));
        text = insert_sorted(
            &text,
            "PBXFileReference",
            &format!(
                "\t\t{id} /* {language} */ = {{isa = PBXFileReference; lastKnownFileType = text.plist.strings; name = {}; path = {}; sourceTree = \"<group>\"; }};\n",
                pbxproj_string(language),
                pbxproj_string(&format!("{app}/{language}.lproj/{NAME}"))
            ),
        );
        children.push_str(&format!("\t\t\t\t{id} /* {language} */,\n"));
        if *language != "en" {
            text = append_after(
                &text,
                "\t\t\t\tBase,\n",
                &format!("\t\t\t\t{},\n", pbxproj_string(language)),
            );
        }
    }
    let configurations = "/* Begin XCBuildConfiguration section */\n";
    text = text.replace(
        configurations,
        &format!(
            "/* Begin PBXVariantGroup section */\n\t\t{group} /* {NAME} */ = {{\n\t\t\tisa = PBXVariantGroup;\n\t\t\tchildren = (\n{children}\t\t\t);\n\t\t\tname = {NAME};\n\t\t\tsourceTree = \"<group>\";\n\t\t}};\n/* End PBXVariantGroup section */\n\n{configurations}"
        ),
    );
    xcode_member(&text, Phase::Resources, NAME, &group)
}

/// `pbxproj` with the object `id`, shown as `name`, in the app's group and in
/// `phase`.
fn xcode_member(pbxproj: &str, phase: Phase, name: &str, id: &str) -> String {
    let build = object_id(&format!("build {name}"));
    let (phase, anchor) = match phase {
        Phase::Resources => (
            "Resources",
            "5E5B1E5AB817A2F53C510AA1 /* PrivacyInfo.xcprivacy in Resources */,\n",
        ),
        Phase::Sources => (
            "Sources",
            "761780EF2CA45674006654EF /* SceneDelegate.swift in Sources */,\n",
        ),
    };
    let text = insert_sorted(
        pbxproj,
        "PBXBuildFile",
        &format!(
            "\t\t{build} /* {name} in {phase} */ = {{isa = PBXBuildFile; fileRef = {id} /* {name} */; }};\n"
        ),
    );
    let text = append_after(
        &text,
        "13B07FB81A68108700A75B9A /* PrivacyInfo.xcprivacy */,\n",
        &format!("\t\t\t\t{id} /* {name} */,\n"),
    );
    append_after(
        &text,
        anchor,
        &format!("\t\t\t\t{build} /* {name} in {phase} */,\n"),
    )
}

/// A stable 24-digit object id for `seed`, as Xcode writes one.
pub fn object_id(seed: &str) -> String {
    // FNV-1a, twice with different offsets, for 96 bits.
    let hash = |offset: u64| {
        seed.bytes().fold(offset, |hash, byte| {
            (hash ^ u64::from(byte)).wrapping_mul(0x0000_0100_0000_01B3)
        })
    };
    format!(
        "{:016X}{:08X}",
        hash(0xCBF2_9CE4_8422_2325),
        hash(0x8422_2325_CBF2_9CE4) as u32
    )
}

/// `line`, an object on one line, added to a pbxproj section in id order as
/// CocoaPods writes them. Other objects of the section can span lines.
pub fn insert_sorted(text: &str, section: &str, line: &str) -> String {
    let begin = format!("/* Begin {section} section */\n");
    let end = format!("/* End {section} section */\n");
    let start = text.find(&begin).expect("the template has the section") + begin.len();
    let stop = text.find(&end).expect("the template ends the section");
    let mut objects: Vec<String> = Vec::new();
    for own in text[start..stop].split_inclusive('\n') {
        // An object begins with its id; its other lines are indented further or close it.
        let begins = own
            .strip_prefix("\t\t")
            .is_some_and(|own| own.starts_with(|c: char| c.is_ascii_hexdigit()));
        match objects.last_mut() {
            Some(last) if !begins => last.push_str(own),
            _ => objects.push(own.to_owned()),
        }
    }
    objects.push(line.to_owned());
    objects.sort_unstable();
    format!("{}{}{}", &text[..start], objects.concat(), &text[stop..])
}

/// `object` added at the end of a pbxproj section, which is made when it is
/// missing.
pub fn insert_section(text: &str, section: &str, object: &str) -> String {
    let end = format!("/* End {section} section */\n");
    if text.contains(&end) {
        return text.replacen(&end, &format!("{object}{end}"), 1);
    }
    let native = "/* Begin PBXNativeTarget section */\n";
    append_before(
        text,
        native,
        &format!("/* Begin {section} section */\n{object}{end}\n"),
    )
}

fn append_before(text: &str, anchor: &str, line: &str) -> String {
    let at = text.find(anchor).expect("the template has the anchor");
    format!("{}{line}{}", &text[..at], &text[at..])
}

/// `line` added right after the first occurrence of `anchor`.
pub fn append_after(text: &str, anchor: &str, line: &str) -> String {
    let at = text.find(anchor).expect("the template has the anchor") + anchor.len();
    format!("{}{line}{}", &text[..at], &text[at..])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_every_plist_value_kind() {
        let value = json!({
            "a": "x & y",
            "b": true,
            "c": 3,
            "d": 1.5,
            "e": ["one", { "f": false }]
        });
        let entries: Vec<(&str, &Value)> = value
            .as_object()
            .unwrap()
            .iter()
            .map(|(key, value)| (key.as_str(), value))
            .collect();
        assert_eq!(
            plist_entries(entries, 1),
            "\t<key>a</key>\n\t<string>x &amp; y</string>\n\
             \t<key>b</key>\n\t<true/>\n\
             \t<key>c</key>\n\t<integer>3</integer>\n\
             \t<key>d</key>\n\t<real>1.5</real>\n\
             \t<key>e</key>\n\t<array>\n\t\t<string>one</string>\n\t\t<dict>\n\t\t\t<key>f</key>\n\t\t\t<false/>\n\t\t</dict>\n\t</array>\n"
        );
    }

    #[test]
    fn finds_a_whole_plist_entry() {
        let plist = crate::template::source("native/ios/__NAME__/Info.plist");
        let security = plist_block(plist, "NSAppTransportSecurity").unwrap();
        assert!(security.starts_with("\t<key>NSAppTransportSecurity</key>\n\t<dict>\n"));
        assert!(security.ends_with("<true/>\n\t</dict>\n"), "{security}");
        assert_eq!(
            plist_block(plist, "LSRequiresIPhoneOS").unwrap(),
            "\t<key>LSRequiresIPhoneOS</key>\n\t<true/>\n"
        );
        // A nested key is not an entry of its own.
        assert_eq!(plist_block(plist, "UISceneDelegateClassName"), None);
    }

    #[test]
    fn writes_a_strings_file() {
        let texts = std::collections::BTreeMap::from([("A".to_owned(), "say \"hi\"\n".to_owned())]);
        assert_eq!(strings_file(&texts), "\"A\" = \"say \\\"hi\\\"\\n\";\n");
    }

    #[test]
    fn converts_colors() {
        assert_eq!(rgb("#1E90FF"), [0x1E, 0x90, 0xFF]);
        assert_eq!(ib_channels("#FF0080"), ["1", "0", "0.50196"]);
    }

    #[test]
    fn resizes_and_flattens_images() {
        let image = RgbaImage::from_pixel(8, 8, Rgba([0, 0, 0, 0]));
        let flat = opaque(&image, [255, 255, 255]);
        assert_eq!(flat.get_pixel(3, 3).0, [255, 255, 255, 255]);
        let round = circle(&RgbaImage::from_pixel(8, 8, Rgba([9, 9, 9, 255])));
        assert_eq!(round.get_pixel(0, 0).0[3], 0);
        assert_eq!(round.get_pixel(4, 4).0[3], 255);
        let bytes = png(&flat, 4, 4);
        let decoded = image::load_from_memory(&bytes).unwrap();
        assert_eq!((decoded.width(), decoded.height()), (4, 4));
        // The same input always encodes to the same bytes.
        assert_eq!(bytes, png(&flat, 4, 4));
    }

    #[test]
    fn adds_a_bundled_file_to_the_xcode_project() {
        let template = crate::template::source("native/ios/__NAME__.xcodeproj/project.pbxproj");
        let project = xcode_file(
            template,
            Phase::Resources,
            "__NAME__/GoogleService-Info.plist",
        );
        let id = object_id("file GoogleService-Info.plist");
        assert_eq!(project.matches(&id).count(), 3);
        assert!(project.contains("path = \"__NAME__/GoogleService-Info.plist\""));
        // Each one-line section stays in id order.
        let begin = project
            .find("/* Begin PBXFileReference section */\n")
            .unwrap();
        let end = project.find("/* End PBXFileReference section */").unwrap();
        let ids: Vec<&str> = project[begin..end]
            .lines()
            .skip(1)
            .map(|line| line.trim_start().split(' ').next().unwrap())
            .collect();
        let mut sorted = ids.clone();
        sorted.sort_unstable();
        assert_eq!(ids, sorted);
    }
}
