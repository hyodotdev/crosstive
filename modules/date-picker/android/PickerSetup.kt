package io.github.hyodotdev.crosstive.datepicker

import android.content.Context
import android.content.res.Configuration
import android.view.ContextThemeWrapper
import android.widget.DatePicker
import androidx.core.content.res.ResourcesCompat
import io.github.hyodotdev.crosstive.Crosstive
import java.util.Locale

/** What a picker shows, read from `pick`'s options or a view's props. */
internal class PickerSetup private constructor(
    val mode: DateMode,
    shown: DateText,
    val minimum: DateText?,
    val maximum: DateText?,
    /** `null` leaves the picker in the app's language. */
    val locale: Locale?
) {
    /** The value shown first, within [minimum] and [maximum]. */
    val value = clamp(shown)

    /** [value] moved within [minimum] and [maximum]. */
    fun clamp(value: DateText): DateText {
        val low = minimum?.let { maxOf(it, value) } ?: value
        return maximum?.let { minOf(it, low) } ?: low
    }

    /**
     * Limits [picker] to [minimum] and [maximum], or to every day a value can name in place of the
     * platform's 1900 to 2100, and names its header in [context]'s language.
     */
    fun configure(picker: DatePicker, context: Context) {
        val low = (minimum ?: EARLIEST).startOfDay()
        val high = (maximum ?: LATEST).endOfDay()
        // A DatePicker keeps its earliest day before its latest one, so the bound that moves
        // away from the other goes first.
        if (low > picker.maxDate) {
            picker.maxDate = high
            picker.minDate = low
        } else {
            picker.minDate = low
            picker.maxDate = high
        }
        nameHeader(picker, context)
    }

    /**
     * The calendar takes the language of its [context], but its header that of the last configuration
     * change it heard of, and that of the device before the first.
     */
    fun nameHeader(picker: DatePicker, context: Context) {
        if (locale != null) picker.dispatchConfigurationChanged(context.resources.configuration)
    }

    companion object {
        /** The first and last days a value's four-digit year can name. */
        private val EARLIEST = DateText(1, 1, 1, 0, 0)
        private val LATEST = DateText(9999, 12, 31, 0, 0)

        @Throws(DatePickerError::class)
        fun read(
            mode: DateMode?,
            value: String?,
            minimum: String?,
            maximum: String?,
            locale: String?,
            minuteInterval: UInt?
        ): PickerSetup {
            val shownMode = mode ?: DateMode.DATE
            val form = when (shownMode) {
                DateMode.DATE -> "a date such as 2026-12-22"
                DateMode.TIME -> "a time such as 14:30"
                DateMode.DATE_TIME -> "a date and time such as 2026-12-22T14:30"
            }

            fun read(text: String, name: String) = DateText.parse(text, shownMode)
                ?: throw DatePickerError.InvalidValue("`$name` \"$text\" is not $form.")
            val low = minimum?.let { read(it, "minimum") }
            val high = maximum?.let { read(it, "maximum") }
            if (low != null && high != null && low > high) {
                throw DatePickerError.InvalidValue("`minimum` $minimum is after `maximum` $maximum.")
            }
            val interval = minuteInterval ?: 1u
            if (interval !in 1u..30u || 60u % interval != 0u) {
                throw DatePickerError.InvalidValue(
                    "`minuteInterval` $interval does not divide 60 or is more than 30."
                )
            }
            val language = locale?.let { Locale.forLanguageTag(it.replace('_', '-')) }
            return PickerSetup(
                shownMode,
                value?.let { read(it, "value") } ?: DateText.now(shownMode),
                low,
                high,
                language?.takeIf { it.language.isNotEmpty() }
            )
        }

        /** [base] with the colors of [appearance], or else of the app, and the language of [locale]. */
        fun styled(base: Context, appearance: PickerAppearance?, locale: Locale?): Context {
            val isDark = appearance?.let { it == PickerAppearance.DARK } ?: Crosstive.isDark(base)
            val night = if (isDark) Configuration.UI_MODE_NIGHT_YES else Configuration.UI_MODE_NIGHT_NO
            val shown = Configuration(base.resources.configuration)
            val isShown = shown.uiMode and Configuration.UI_MODE_NIGHT_MASK == night
            if (appearance == null && locale == null && isShown) return base
            shown.uiMode = shown.uiMode and Configuration.UI_MODE_NIGHT_MASK.inv() or night
            locale?.let { shown.setLocale(it) }
            // A theme copied from the app's: ContextThemeWrapper would lay the device's default over it.
            val theme = base.createConfigurationContext(shown).resources.newTheme().apply {
                setTo(base.theme)
                // The copy keeps the colors of the mode it was made in until it is read again.
                ResourcesCompat.ThemeCompat.rebase(this)
                when (appearance) {
                    PickerAppearance.LIGHT -> applyStyle(android.R.style.ThemeOverlay_Material_Light, true)
                    PickerAppearance.DARK -> applyStyle(android.R.style.ThemeOverlay_Material_Dark, true)
                    null -> Unit
                }
            }
            return ContextThemeWrapper(base, theme).apply { applyOverrideConfiguration(shown) }
        }
    }
}
