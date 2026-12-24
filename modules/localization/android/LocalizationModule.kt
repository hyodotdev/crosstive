package io.github.hyodotdev.crosstive.localization

import android.os.LocaleList

/** The Kotlin implementation of the Localization module. */
class LocalizationModule : LocalizationSpec {
    override fun locales(): List<Locale> {
        // The resources' own list begins with a language that the app's libraries have texts in.
        val locales = LocaleList.getDefault()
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
