import Foundation

/// The Swift implementation of the Localization module, on iOS and tvOS.
final class LocalizationModule: LocalizationSpec {
    init() {}

    func locales() -> [Locale] {
        let tags = Foundation.Locale.preferredLanguages
        return (tags.isEmpty ? ["en"] : tags).map { tag in
            let (language, region) = Self.parts(of: tag)
            return Locale(tag: tag, language: language ?? tag, region: region)
        }
    }

    /// The language and region codes of a language tag.
    private static func parts(of tag: String) -> (language: String?, region: String?) {
        guard #available(iOS 16.0, tvOS 16.0, *) else {
            let parts = Foundation.Locale.components(fromIdentifier: tag)
            return (
                parts[NSLocale.Key.languageCode.rawValue], parts[NSLocale.Key.countryCode.rawValue]
            )
        }
        let parts = Foundation.Locale.Components(identifier: tag).languageComponents
        return (parts.languageCode?.identifier, parts.region?.identifier)
    }
}
