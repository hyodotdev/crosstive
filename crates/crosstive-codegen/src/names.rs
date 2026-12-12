//! Case conversion shared by every language plugin.

use crosstive_ir::PLATFORMS;

/// `battery_changed` → `batteryChanged`; a platform suffix keeps its fixed
/// spelling: `idfv_ios` → `idfvIOS`.
pub fn camel(snake: &str) -> String {
    let pascal = pascal(snake);
    let mut chars = pascal.chars();
    match chars.next() {
        Some(first) => first.to_ascii_lowercase().to_string() + chars.as_str(),
        None => pascal,
    }
}

/// `battery_changed` → `BatteryChanged`; `idfv_ios` → `IdfvIOS`.
pub fn pascal(snake: &str) -> String {
    let (stem, suffix) = PLATFORMS
        .iter()
        .find_map(|p| {
            snake
                .strip_suffix(p.snake_suffix)
                .map(|stem| (stem, p.pascal_suffix))
        })
        .unwrap_or((snake, ""));
    let mut out = String::new();
    for word in stem.split('_').filter(|w| !w.is_empty()) {
        let mut chars = word.chars();
        if let Some(first) = chars.next() {
            out.push(first.to_ascii_uppercase());
            out.push_str(chars.as_str());
        }
    }
    out.push_str(suffix);
    out
}

/// `NotFound` → `not-found`; `IOError` → `io-error`.
pub fn kebab(pascal: &str) -> String {
    separated(pascal, '-')
}

/// `NotFound` → `not_found`.
pub fn snake(pascal: &str) -> String {
    separated(pascal, '_')
}

/// `NotFound` → `NOT_FOUND`.
pub fn screaming(pascal: &str) -> String {
    snake(pascal).to_ascii_uppercase()
}

fn separated(pascal: &str, separator: char) -> String {
    let chars: Vec<char> = pascal.chars().collect();
    let mut out = String::new();
    for (index, &c) in chars.iter().enumerate() {
        if c.is_ascii_uppercase() && index > 0 {
            let after_lower = !chars[index - 1].is_ascii_uppercase();
            let before_lower = chars.get(index + 1).is_some_and(|n| n.is_ascii_lowercase());
            if after_lower || before_lower {
                out.push(separator);
            }
        }
        out.push(c.to_ascii_lowercase());
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converts_members() {
        assert_eq!(camel("battery_changed"), "batteryChanged");
        assert_eq!(camel("get"), "get");
        assert_eq!(camel("idfv_ios"), "idfvIOS");
        assert_eq!(camel("sdk_int_android"), "sdkIntAndroid");
        assert_eq!(pascal("battery_changed"), "BatteryChanged");
    }

    #[test]
    fn converts_variants() {
        assert_eq!(kebab("NotFound"), "not-found");
        assert_eq!(kebab("Io"), "io");
        assert_eq!(kebab("IOError"), "io-error");
        assert_eq!(snake("CompactReport"), "compact_report");
        assert_eq!(screaming("NotFound"), "NOT_FOUND");
    }
}
