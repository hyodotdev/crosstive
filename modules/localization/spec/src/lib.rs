//! Spec of the Localization module: declarations only.

/// The languages the user prefers. Implemented in Swift and Kotlin, and in
/// TypeScript on the web.
#[crosstive::module(name = "Localization", kind = "platform")]
pub trait Localization {
    /// The user's languages, most preferred first. Never empty.
    fn locales(&self) -> Vec<Locale>;
}

/// A language the user prefers.
#[crosstive::record]
pub struct Locale {
    /// BCP 47 tag, such as `ko-KR`.
    pub tag: String,
    /// Language code, such as `ko`.
    pub language: String,
    /// Region code, such as `KR`, or nothing when the tag names none.
    pub region: Option<String>,
}
