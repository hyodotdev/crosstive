import Foundation

/// The Swift implementation of the Localization module, on iOS and tvOS.
final class LocalizationModule: LocalizationSpec {
    init() {}

    func locales() -> [Locale] {
        let tags = Foundation.Locale.preferredLanguages
        return (tags.isEmpty ? ["en"] : tags).map { tag in
            // `Locale.Language` needs iOS 16.
            let parts = Foundation.Locale.components(fromIdentifier: tag)
            return Locale(
                tag: tag,
                language: parts[NSLocale.Key.languageCode.rawValue] ?? tag,
                region: parts[NSLocale.Key.countryCode.rawValue]
            )
        }
    }
}
