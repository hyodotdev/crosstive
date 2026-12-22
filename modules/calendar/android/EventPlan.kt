package io.github.hyodotdev.crosstive.calendar

import java.util.Calendar
import java.util.Date
import java.util.GregorianCalendar
import java.util.Locale
import java.util.TimeZone

/**
 * What [EventDetails] asks for, checked, completed from the event it changes,
 * and as Android stores it. The rules are the same as in `ios/EventPlan.swift`.
 * [device] is the zone a new event without its own is in; a new event has no [kept].
 */
internal class EventPlan(event: EventDetails, private val device: TimeZone, private val kept: Kept? = null) {
    /** What an event has before an update, as Android stores it. */
    class Kept(
        val isAllDay: Boolean,
        val start: Long,
        val end: Long,
        val zone: String,
        val rule: String?,
        /** Whether it also happens at times, or skips some, that no [rule] tells. */
        val hasOtherTimes: Boolean
    ) {
        val isRepeating: Boolean get() = rule != null || hasOtherTimes

        /** One of its times, which repeats by [rule]. */
        fun at(time: Long, rule: String?, hasOtherTimes: Boolean): Kept =
            Kept(isAllDay, time, time + end - start, zone, rule, hasOtherTimes)

        /** The rule as the spec has it, or `null` when the spec cannot tell how the event repeats. */
        fun repeats(device: TimeZone): Recurrence? =
            if (hasOtherTimes) null else rule?.let { read(it, this, device) }
    }

    /** Whether the event lasts all day; [start] and [end] are then midnights in UTC. */
    val isAllDay: Boolean

    val start: Long

    /** For an all-day event, the midnight after its last day. */
    val end: Long

    val zone: String

    /** The recurrence as RFC 5545 writes it. */
    val rule: String?

    /** Whether the event happens more than once. */
    val isRepeating: Boolean

    /** The length as RFC 5545 writes it, which Android wants in place of the end of a repeating event. */
    val duration: String

    /** Whether the times, the zone, or the recurrence are to be written. */
    val changesTimes: Boolean

    /** Minutes before the start, each once, the nearest first, or `null` to keep them. */
    val reminders: List<UInt>? = event.reminders?.distinct()?.sorted()

    init {
        check(event)
        val hasDays = event.firstDay != null || event.lastDay != null
        val isMoved = hasDays || event.startsAt != null || event.endsAt != null
        isAllDay = if (isMoved) hasDays else kept?.isAllDay == true
        changesTimes = kept == null || isMoved || event.timeZone != null || event.repeats != null
        // Days say nothing about hours, nor hours about days.
        val old = kept?.takeIf { it.isAllDay == isAllDay }
        val begins: Long
        if (isAllDay) {
            val first = day(event.firstDay, "firstDay", old?.let { Day.ofUtc(it.start) })
            val last = day(event.lastDay, "lastDay", old?.let { Day.ofUtc(maxOf(it.start, it.end - 1)) })
            if (first.number > last.number) {
                throw CalendarError.InvalidEvent("`lastDay` is before `firstDay`.")
            }
            start = first.number * DAY_MS
            end = (last.number + 1) * DAY_MS
            zone = "UTC"
            duration = "P${last.number - first.number + 1}D"
            begins = first.start(device)
        } else {
            begins = moment(event.startsAt, "startsAt", old?.start)
            val ends = moment(event.endsAt, "endsAt", old?.end)
            if (begins > ends) throw CalendarError.InvalidEvent("`endsAt` is before `startsAt`.")
            // Whole seconds, as EventKit and the length of a repeating event have them.
            start = Math.floorDiv(begins, 1000L) * 1000
            end = Math.floorDiv(ends, 1000L) * 1000
            zone = event.timeZone ?: old?.zone ?: device.id
            duration = "PT${(end - start) / 1000}S"
        }
        val given = event.repeats
        val until = when {
            given != null -> given.until?.let { moment(it, "repeats.until") }

            // A series that keeps its end must not move past it.
            isMoved && kept?.rule != null -> ending(kept.rule, kept.isAllDay, device)

            else -> null
        }
        if (until != null && until < begins) {
            throw CalendarError.InvalidEvent("`repeats.until` is before the start.")
        }
        rule = when {
            given != null -> if (given.count == 1u) null else rule(given)

            // The rule may name the day of the old start, and its end has the form of that start.
            changesTimes -> kept?.repeats(device)
                ?.let { rule(RecurrenceDetails(it.every, it.interval, it.count, it.until)) }
                ?: kept?.rule

            else -> kept?.rule
        }
        isRepeating = rule != null || (given == null && kept?.hasOtherTimes == true)
    }

    /**
     * Where [time] of the old series is in this one: as far from the start as
     * before on a clock, so it stays at the hour when the clocks change.
     */
    fun moved(time: Long): Long {
        if (kept == null) return time
        val before = TimeZone.getTimeZone(if (kept.isAllDay) "UTC" else kept.zone)
        val after = TimeZone.getTimeZone(zone)
        val step = start + after.getOffset(start) - kept.start - before.getOffset(kept.start)
        return fromClock(time + before.getOffset(time) + step, after)
    }

    /** [check] has checked the numbers. */
    private fun rule(repeats: RecurrenceDetails): String {
        val unit = when (repeats.every) {
            RecurrenceUnit.DAY -> "DAILY"
            RecurrenceUnit.WEEK -> "WEEKLY"
            RecurrenceUnit.MONTH -> "MONTHLY"
            RecurrenceUnit.YEAR -> "YEARLY"
        }
        val rule = "FREQ=$unit;INTERVAL=${repeats.interval ?: 1u}"
        if (repeats.until == null) return if (repeats.count == null) rule else "$rule;COUNT=${repeats.count}"
        val until = moment(repeats.until, "repeats.until")
        // The end has the form of the start: a day, or a moment in UTC.
        if (isAllDay) return "$rule;UNTIL=${Day.of(until, device).compact}"
        return "$rule;UNTIL=${stored(until, false)}"
    }

    companion object {
        const val DAY_MS = 86_400_000L

        /** Leaves out offsets such as `GMT+9`, which the platforms read differently. */
        private val ZONE = Regex("[A-Za-z_]+(/[A-Za-z0-9_+-]+)*")

        private fun isZone(name: String): Boolean =
            ZONE.matches(name) && TimeZone.getAvailableIDs().contains(name)

        /** The time [options] names, or `null` for every time. */
        fun at(options: OccurrenceOptions): Long? {
            if (options.at == null && options.following == true) {
                throw CalendarError.InvalidEvent("`following` needs `at`.")
            }
            return options.at?.let { moment(it, "at") }
        }

        /** Checks a new calendar and returns its color, if it has one. */
        fun color(calendar: NewCalendar): Int? {
            if (calendar.title.isBlank()) throw CalendarError.InvalidCalendar("`title` is empty.")
            val color = calendar.color ?: return null
            if (!COLOR.matches(color)) {
                throw CalendarError.InvalidCalendar("`color` is not a color as #3478F6: $color")
            }
            return color.drop(1).toInt(16)
        }

        private val COLOR = Regex("#[0-9A-Fa-f]{6}")

        /** Refuses what is wrong whatever the event has now, so an update can ask before it reads it. */
        fun check(event: EventDetails, options: OccurrenceOptions) {
            check(event)
            if (at(options) == null) return
            if (event.calendarId != null) {
                throw CalendarError.InvalidEvent("`calendarId` moves every time: leave out `at`.")
            }
            if (event.repeats != null && options.following != true) {
                throw CalendarError.InvalidEvent("`repeats` needs `following`, or no `at`.")
            }
        }

        private fun check(event: EventDetails) {
            val zone = event.timeZone
            if (zone != null && !isZone(zone)) {
                throw CalendarError.InvalidEvent("`timeZone` is not a time zone: $zone")
            }
            if ((event.firstDay != null || event.lastDay != null) &&
                (event.startsAt != null || event.endsAt != null)
            ) {
                throw CalendarError.InvalidEvent(
                    "An event has `startsAt` and `endsAt`, or `firstDay` and `lastDay`."
                )
            }
            event.startsAt?.let { moment(it, "startsAt") }
            event.endsAt?.let { moment(it, "endsAt") }
            event.firstDay?.let { day(it, "firstDay") }
            event.lastDay?.let { day(it, "lastDay") }
            event.repeats?.let { check(it) }
        }

        private fun check(repeats: RecurrenceDetails) {
            val counts = 1u..Int.MAX_VALUE.toUInt()
            if ((repeats.interval ?: 1u) !in counts) {
                throw CalendarError.InvalidEvent("`repeats.interval` is not a count from 1.")
            }
            if ((repeats.count ?: 1u) !in counts) {
                throw CalendarError.InvalidEvent("`repeats.count` is not a count from 1.")
            }
            if (repeats.until == null) return
            if (repeats.count != null) {
                throw CalendarError.InvalidEvent("`repeats` has `count` or `until`, not both.")
            }
            moment(repeats.until, "repeats.until")
        }

        private val WEEKDAYS = listOf("SU", "MO", "TU", "WE", "TH", "FR", "SA")

        /** The parts of a rule by their names. */
        private fun partsOf(rule: String): Map<String, String> =
            rule.uppercase(Locale.ROOT).removePrefix("RRULE:").split(';').filter { '=' in it }
                .associate { it.substringBefore('=').trim() to it.substringAfter('=').trim() }

        /** A stored [rule], or `null` for one the spec cannot tell, such as the first Monday of a month. */
        private fun read(rule: String, event: Kept, device: TimeZone): Recurrence? {
            // Several rules are written one per line.
            if ('\n' in rule.trim()) return null
            val parts = partsOf(rule)
            val start = GregorianCalendar(TimeZone.getTimeZone(event.zone), Locale.ROOT)
                .apply { timeInMillis = event.start }
            val day = start.get(Calendar.DAY_OF_MONTH).toString()
            val month = (start.get(Calendar.MONTH) + 1).toString()
            val weekday = WEEKDAYS[start.get(Calendar.DAY_OF_WEEK) - 1]
            // A rule may name the day of its start again.
            val (unit, same) = when (parts["FREQ"]) {
                "DAILY" -> RecurrenceUnit.DAY to emptyMap<String, String>()
                "WEEKLY" -> RecurrenceUnit.WEEK to mapOf("BYDAY" to weekday)
                "MONTHLY" -> RecurrenceUnit.MONTH to mapOf("BYMONTHDAY" to day)
                "YEARLY" -> RecurrenceUnit.YEAR to mapOf("BYMONTH" to month, "BYMONTHDAY" to day)
                else -> return null
            }
            if (parts.any { (name, value) -> name.startsWith("BY") && same[name] != value }) return null
            // Without its month, a yearly rule for a day means every month.
            if (unit == RecurrenceUnit.YEAR && "BYMONTHDAY" in parts && "BYMONTH" !in parts) return null
            return Recurrence(
                every = unit,
                interval = parts["INTERVAL"]?.toUIntOrNull() ?: 1u,
                count = parts["COUNT"]?.toUIntOrNull(),
                until = ending(rule, event.isAllDay, device)?.toDouble()
            )
        }

        /** [rule] with its last time before [end]. */
        fun ended(rule: String, end: Long, isAllDay: Boolean): String {
            val until = "UNTIL=${stored(end - 1000, isAllDay)}"
            return rule.lines().joinToString("\n") { line ->
                val parts = line.split(';').filterNot {
                    it.startsWith("COUNT=", ignoreCase = true) || it.startsWith("UNTIL=", ignoreCase = true)
                }
                (parts + until).joinToString(";")
            }
        }

        private val COUNT = Regex("COUNT=([0-9]+)", RegexOption.IGNORE_CASE)

        fun hasCount(rule: String): Boolean = COUNT.containsMatchIn(rule)

        /** [rule] with a count that leaves out the first [times]. */
        fun after(rule: String, times: Int): String =
            COUNT.replace(rule) { "COUNT=${maxOf(1L, it.groupValues[1].toLong() - times)}" }

        /** The moments in a column such as `EXDATE`. Each line may name the zone of its times first. */
        fun times(column: String?): List<Long> = column.orEmpty().lines().flatMap { line ->
            val zone = TimeZone.getTimeZone(line.substringBefore(';', "UTC").trim())
            line.substringAfter(';').split(',').mapNotNull { text ->
                val time = text.trim()
                clock(time)?.let { if (time.endsWith("Z")) it else fromClock(it, zone) }
            }
        }

        /** What [times] reads, or `null` for no times. */
        fun column(times: List<Long>, isAllDay: Boolean): String? =
            times.distinct().sorted().joinToString(",") { stored(it, isAllDay) }.ifEmpty { null }

        /** A moment as RFC 5545 writes it: a day, or a time in UTC. */
        private fun stored(moment: Long, isAllDay: Boolean): String {
            val day = Day.ofUtc(moment).compact
            if (isAllDay) return day
            val second = Math.floorMod(Math.floorDiv(moment, 1000L), DAY_MS / 1000)
            return String.format(
                Locale.ROOT,
                "%sT%02d%02d%02dZ",
                day,
                second / 3600,
                second / 60 % 60,
                second % 60
            )
        }

        /** The moment at which a clock in [zone] shows what one in UTC shows at [clock]. */
        private fun fromClock(clock: Long, zone: TimeZone): Long =
            clock - zone.getOffset(clock - zone.getOffset(clock))

        private val TIME =
            Regex("([0-9]{4})([0-9]{2})([0-9]{2})(?:T([0-9]{2})([0-9]{2})([0-9]{2})Z?)?")

        /** The moment at which a clock in UTC shows a [text] such as `20261222T190000`. */
        private fun clock(text: String): Long? {
            val texts = TIME.matchEntire(text)?.groupValues?.drop(1) ?: return null
            val day = Day.parse("${texts[0]}-${texts[1]}-${texts[2]}") ?: return null
            val (hours, minutes, seconds) = texts.drop(3).map { it.toLongOrNull() ?: 0L }
            return day.number * DAY_MS + ((hours * 60 + minutes) * 60 + seconds) * 1000
        }

        /** The moment after which [rule] ends, or `null` for one without such a moment. */
        private fun ending(rule: String, isAllDay: Boolean, device: TimeZone): Long? {
            val until = partsOf(rule)["UNTIL"]?.let { clock(it) } ?: return null
            // The whole day still counts.
            return if (isAllDay) Day.ofUtc(until).end(device) - 1000 else until
        }

        private val DURATION =
            Regex("P(?:([0-9]+)W)?(?:([0-9]+)D)?T?(?:([0-9]+)H)?(?:([0-9]+)M)?(?:([0-9]+)S)?")

        /** The milliseconds of a stored length, such as `PT3600S`, `P3600S`, or `P1D`. */
        fun length(duration: String): Long {
            val units = listOf(7 * DAY_MS, DAY_MS, 3_600_000L, 60_000L, 1000L)
            val parts = DURATION.matchEntire(duration.trim().removePrefix("+"))
            val counts = parts?.groupValues?.drop(1).orEmpty()
            return counts.zip(units) { count, unit -> (count.toLongOrNull() ?: 0L) * unit }.sum()
        }

        /** Checks what `events` is asked for. */
        fun range(query: EventQuery): LongRange {
            val from = moment(query.from, "from")
            val to = moment(query.to, "to")
            if (from > to) throw CalendarError.InvalidEvent("`to` is before `from`.")
            // Four years with their leap day.
            if (to - from > 1461 * DAY_MS) {
                throw CalendarError.InvalidEvent("`from` and `to` are more than four years apart.")
            }
            return from..to
        }

        /** Whether an event is on at some moment of [range]. One that ends as the range starts is not. */
        fun touches(start: Long, end: Long, range: LongRange): Boolean =
            start <= range.last && (end > range.first || start >= range.first)

        private fun moment(value: Double?, field: String, kept: Long? = null): Long {
            if (value == null) return kept ?: throw CalendarError.InvalidEvent("`$field` is missing.")
            // The years 1 to 9999.
            if (!(value >= -62_135_596_800_000.0 && value <= 253_402_300_799_999.0)) {
                throw CalendarError.InvalidEvent("`$field` is not a moment in milliseconds.")
            }
            return Math.floor(value).toLong()
        }

        private fun day(text: String?, field: String, kept: Day? = null): Day {
            if (text == null) return kept ?: throw CalendarError.InvalidEvent("`$field` is missing.")
            return Day.parse(text)
                ?: throw CalendarError.InvalidEvent("`$field` is not a day as 2026-12-22: $text")
        }
    }
}

/** A day of the Gregorian calendar, in no time zone. `java.time` needs Android 8. */
internal class Day private constructor(private val year: Int, private val month: Int, private val day: Int) {
    val text: String get() = String.format(Locale.ROOT, "%04d-%02d-%02d", year, month, day)

    val compact: String get() = String.format(Locale.ROOT, "%04d%02d%02d", year, month, day)

    /** Days since 1970-01-01. */
    val number: Long
        get() = Math.floorDiv(utc().apply { set(year, month - 1, day) }.timeInMillis, EventPlan.DAY_MS)

    /** The first moment of the day in [zone]. Where the clocks change at midnight that is not 0:00. */
    fun start(zone: TimeZone): Long {
        val calendar = GregorianCalendar(zone, Locale.ROOT).apply {
            clear()
            set(year, month - 1, day)
        }
        // Of a midnight that comes twice the calendar gives the second.
        var start = calendar.timeInMillis
        while (of(start - STEP_MS, zone).number >= number) start -= STEP_MS
        return start
    }

    /** The first moment after the day in [zone]. */
    fun end(zone: TimeZone): Long = ofUtc((number + 1) * EventPlan.DAY_MS).start(zone)

    companion object {
        /** Clocks change by whole quarters of an hour. */
        private const val STEP_MS = 900_000L

        private val TEXT = Regex("([0-9]{4})-([0-9]{2})-([0-9]{2})")

        private fun utc() = GregorianCalendar(TimeZone.getTimeZone("UTC"), Locale.ROOT).apply { clear() }

        /** Reads `2026-12-22`, or returns `null` for a day that does not exist. */
        fun parse(text: String): Day? {
            val parts = TEXT.matchEntire(text)?.groupValues?.drop(1)?.map(String::toInt) ?: return null
            val (year, month, day) = parts
            // The Gregorian calendar starts in 1582, and platforms count earlier days differently.
            if (year < 1583 || month !in 1..12) return null
            val last = utc().apply { set(year, month - 1, 1) }.getActualMaximum(Calendar.DAY_OF_MONTH)
            return if (day in 1..last) Day(year, month, day) else null
        }

        /** The day a moment is on in [zone]. */
        fun of(moment: Long, zone: TimeZone): Day {
            val calendar = GregorianCalendar(zone, Locale.ROOT).apply { time = Date(moment) }
            return Day(
                calendar.get(Calendar.YEAR),
                calendar.get(Calendar.MONTH) + 1,
                calendar.get(Calendar.DAY_OF_MONTH)
            )
        }

        /** The day a moment is on in UTC, which is how Android stores the days of an all-day event. */
        fun ofUtc(moment: Long): Day = of(moment, TimeZone.getTimeZone("UTC"))
    }
}
