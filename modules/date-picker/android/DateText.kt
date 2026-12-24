package io.github.hyodotdev.crosstive.datepicker

import java.util.GregorianCalendar
import java.util.Locale

/**
 * A value as the module writes it: `2026-12-22`, `14:30`, or `2026-12-22T14:30`, with ASCII
 * digits, in the Gregorian calendar. [month] is 1 to 12. A date has no time, and a time the
 * day 2001-01-01, so values of one mode compare as they read.
 */
internal data class DateText(val year: Int, val month: Int, val day: Int, val hour: Int, val minute: Int) :
    Comparable<DateText> {
    override fun compareTo(other: DateText): Int = compareValuesBy(
        this,
        other,
        DateText::year,
        DateText::month,
        DateText::day,
        DateText::hour,
        DateText::minute
    )

    fun text(mode: DateMode): String {
        val date = String.format(Locale.ROOT, "%04d-%02d-%02d", year, month, day)
        val time = String.format(Locale.ROOT, "%02d:%02d", hour, minute)
        return when (mode) {
            DateMode.DATE -> date
            DateMode.TIME -> time
            DateMode.DATE_TIME -> "${date}T$time"
        }
    }

    /** The first millisecond of this day in the device's time zone, which a `DatePicker` reads. */
    fun startOfDay(): Long = millis(0, 0, 0, 0)

    /** The last millisecond of this day in the device's time zone. */
    fun endOfDay(): Long = millis(23, 59, 59, 999)

    // A DatePicker's calendar in the device's zone; a time that does not exist moves later.
    private fun millis(hour: Int, minute: Int, second: Int, millisecond: Int): Long =
        GregorianCalendar().apply {
            clear()
            set(year, month - 1, day, hour, minute, second)
            set(GregorianCalendar.MILLISECOND, millisecond)
        }.timeInMillis

    companion object {
        private val FORMS = mapOf(
            DateMode.DATE to Regex("""(\d{4})-(\d{2})-(\d{2})"""),
            DateMode.TIME to Regex("""(\d{2}):(\d{2})"""),
            DateMode.DATE_TIME to Regex("""(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})""")
        )

        /** The value [text] names, or `null` when it is not in the form of [mode] or names no such day or time. */
        fun parse(text: String, mode: DateMode): DateText? {
            val match = FORMS.getValue(mode).matchEntire(text) ?: return null
            val numbers = match.groupValues.drop(1).map(String::toInt)
            val value = when (mode) {
                DateMode.DATE -> DateText(numbers[0], numbers[1], numbers[2], 0, 0)
                DateMode.TIME -> DateText(2001, 1, 1, numbers[0], numbers[1])
                DateMode.DATE_TIME -> DateText(numbers[0], numbers[1], numbers[2], numbers[3], numbers[4])
            }
            return value.takeIf {
                it.year >= 1 && it.month in 1..12 && it.day in 1..days(it.month, it.year) &&
                    it.hour in 0..23 && it.minute in 0..59
            }
        }

        /** Now on the device, in the form of [mode]. */
        fun now(mode: DateMode): DateText {
            val now = GregorianCalendar()
            val date = DateText(
                now.get(GregorianCalendar.YEAR),
                now.get(GregorianCalendar.MONTH) + 1,
                now.get(GregorianCalendar.DAY_OF_MONTH),
                now.get(GregorianCalendar.HOUR_OF_DAY),
                now.get(GregorianCalendar.MINUTE)
            )
            return when (mode) {
                DateMode.DATE -> date.copy(hour = 0, minute = 0)
                DateMode.TIME -> date.copy(year = 2001, month = 1, day = 1)
                DateMode.DATE_TIME -> date
            }
        }

        private fun days(month: Int, year: Int): Int = when (month) {
            2 -> if (year % 4 == 0 && (year % 100 != 0 || year % 400 == 0)) 29 else 28
            4, 6, 9, 11 -> 30
            else -> 31
        }
    }
}
