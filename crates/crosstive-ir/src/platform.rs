//! The platform registry.
//!
//! A platform is data, not a branch in the generator. Supporting a new one
//! starts with a row here; nothing in the IR names a platform by field.

/// One target platform and how specs and generated code spell it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Platform {
    /// Id used in specs, the IR, and manifests: `ios`.
    pub id: &'static str,
    /// Suffix on a Rust member that only this platform implements: `_ios`.
    pub snake_suffix: &'static str,
    /// The same suffix in camelCase and PascalCase names: `IOS`.
    pub pascal_suffix: &'static str,
    /// Name shown in documentation: `iOS`. For a Swift platform, also the
    /// name Swift's `os()` condition takes.
    pub display_name: &'static str,
    /// Language a thin module is implemented in on this platform.
    pub language: &'static str,
}

/// Every platform the generator knows, sorted by id.
pub const PLATFORMS: &[Platform] = &[
    Platform {
        id: "android",
        snake_suffix: "_android",
        pascal_suffix: "Android",
        display_name: "Android",
        language: "kotlin",
    },
    Platform {
        id: "ios",
        snake_suffix: "_ios",
        pascal_suffix: "IOS",
        display_name: "iOS",
        language: "swift",
    },
    Platform {
        id: "tvos",
        snake_suffix: "_tvos",
        pascal_suffix: "TVOS",
        display_name: "tvOS",
        language: "swift",
    },
    Platform {
        id: "web",
        snake_suffix: "_web",
        pascal_suffix: "Web",
        display_name: "Web",
        language: "typescript",
    },
];

/// Looks up a platform by id.
pub fn platform(id: &str) -> Option<&'static Platform> {
    PLATFORMS.iter().find(|p| p.id == id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn registry_is_sorted_and_unique() {
        let ids: Vec<_> = PLATFORMS.iter().map(|p| p.id).collect();
        let mut sorted = ids.clone();
        sorted.sort_unstable();
        sorted.dedup();
        assert_eq!(ids, sorted);
    }

    #[test]
    fn looks_up_by_id() {
        assert_eq!(platform("ios").unwrap().pascal_suffix, "IOS");
        assert!(platform("windows").is_none());
    }
}
