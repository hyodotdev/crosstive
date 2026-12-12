package io.github.hyodotdev.crosstive.localization

import io.github.hyodotdev.crosstive.Crosstive

/** The Kotlin implementation of the Localization module. */
class LocalizationModule : LocalizationSpec {
    override fun locales(): List<Locale> {
        val locales = Crosstive.applicationContext.resources.configuration.locales
        return List(locales.size()) { index ->
            val locale = locales[index]
            Locale(
                tag = locale.toLanguageTag(),
                // `locale.language` still reports the codes `iw`, `ji`, and `in`.
                language = locale.toLanguageTag().substringBefore('-'),
                region = locale.country.ifEmpty { null }
            )
        }
    }
}
