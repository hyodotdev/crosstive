package io.github.hyodotdev.crosstive.calendar

import android.content.ContentResolver
import android.content.ContentUris
import android.content.ContentValues
import android.database.Cursor
import android.net.Uri
import android.provider.CalendarContract
import android.provider.CalendarContract.Calendars
import android.provider.CalendarContract.Events
import android.provider.CalendarContract.Instances
import android.provider.CalendarContract.Reminders
import java.text.Collator
import java.util.Locale
import java.util.TimeZone

/** The calendars and events that `CalendarContract` holds. */
internal class DeviceEvents(private val resolver: ContentResolver) {
    private class Known(val calendar: DeviceCalendar, val isPrimary: Boolean, val isVisible: Boolean)

    fun calendars(): List<DeviceCalendar> {
        val known = resolver.rows(Calendars.CONTENT_URI, CALENDAR, order = Calendars._ID) { row ->
            row.map {
                // A calendar that belongs to no account names itself here.
                val isLocal = it.getString(3) == CalendarContract.ACCOUNT_TYPE_LOCAL
                Known(
                    DeviceCalendar(
                        id = it.getLong(0).toString(),
                        title = it.getString(1).orEmpty(),
                        account = it.getString(2)?.takeUnless { name -> isLocal || name.isEmpty() },
                        color = String.format(Locale.ROOT, "#%06X", it.getInt(4) and 0xFFFFFF),
                        writable = it.getInt(5) >= Calendars.CAL_ACCESS_CONTRIBUTOR
                    ),
                    isPrimary = it.getInt(6) != 0,
                    isVisible = it.getInt(7) != 0
                )
            }
        }
        // Android names no default. The calendar app starts with an account's own calendar.
        val default = known.filter { it.calendar.writable }
            .maxWithOrNull(compareBy({ it.isPrimary }, { it.isVisible }, { it.calendar.account != null }))
        val others = known.filter { it !== default }.map { it.calendar }
        return listOfNotNull(default?.calendar) + others.sortedWith(compareBy(TITLES) { it.title })
    }

    /** The calendar with this ID, or the default one, which the app can change. */
    fun target(id: String?): Long {
        val calendars = calendars()
        val calendar = if (id == null) {
            calendars.firstOrNull()
        } else {
            calendars.firstOrNull { it.id == id } ?: throw CalendarError.NotFound()
        }
        if (calendar?.writable != true) throw CalendarError.ReadOnly()
        return calendar.id.toLong()
    }

    /** Adds a calendar that no account syncs. [app] names whose it is, also after a new installation. */
    fun addCalendar(calendar: NewCalendar, color: Int?, app: String): String {
        // Android takes a calendar only from the one who syncs its account.
        val uri = Calendars.CONTENT_URI.buildUpon()
            .appendQueryParameter(CalendarContract.CALLER_IS_SYNCADAPTER, "true")
            .appendQueryParameter(Calendars.ACCOUNT_NAME, app)
            .appendQueryParameter(Calendars.ACCOUNT_TYPE, CalendarContract.ACCOUNT_TYPE_LOCAL)
            .build()
        val row = ContentValues().apply {
            put(Calendars.ACCOUNT_NAME, app)
            put(Calendars.ACCOUNT_TYPE, CalendarContract.ACCOUNT_TYPE_LOCAL)
            put(Calendars.NAME, calendar.title)
            put(Calendars.CALENDAR_DISPLAY_NAME, calendar.title)
            put(Calendars.CALENDAR_COLOR, (color ?: BLUE) or OPAQUE)
            put(Calendars.CALENDAR_ACCESS_LEVEL, Calendars.CAL_ACCESS_OWNER)
            // The account's name here would make it the main calendar.
            put(Calendars.OWNER_ACCOUNT, calendar.title)
            put(Calendars.VISIBLE, 1)
            // Without it Android lists none of its events.
            put(Calendars.SYNC_EVENTS, 1)
        }
        val added = resolver.insert(uri, row) ?: throw CalendarError.Failed("Android returned no calendar.")
        return ContentUris.parseId(added).toString()
    }

    /** Deletes a calendar that [addCalendar] added for [app]. */
    fun removeCalendar(id: String, app: String) {
        val number = id.toLongOrNull() ?: throw CalendarError.NotFound()
        val uri = ContentUris.withAppendedId(Calendars.CONTENT_URI, number)
        val isOwn = resolver.rows(uri, arrayOf(Calendars.ACCOUNT_NAME, Calendars.ACCOUNT_TYPE)) {
            if (!it.moveToFirst()) throw CalendarError.NotFound()
            it.getString(0) == app && it.getString(1) == CalendarContract.ACCOUNT_TYPE_LOCAL
        }
        if (!isOwn) throw CalendarError.ReadOnly()
        resolver.delete(uri, null, null)
    }

    private class Found(
        val row: Long,
        val series: Long?,
        val calendar: Long,
        val title: String,
        val start: Long,
        val end: Long,
        val days: Pair<Day, Day>?,
        val location: String?,
        val notes: String?,
        val zone: String?,
        val isRecurring: Boolean
    )

    /** What is the same for every time an event happens. */
    private class Series(val start: Long, val day: Day?, val repeats: Recurrence?)

    fun find(range: LongRange, calendarIds: List<String>?, zone: TimeZone): List<CalendarEvent> {
        if (calendarIds != null) {
            val known = calendars().map { it.id }.toSet()
            if (!known.containsAll(calendarIds)) throw CalendarError.NotFound()
            if (calendarIds.isEmpty()) return emptyList()
        }
        val where = calendarIds?.let { "$LIVE AND ${Events.CALENDAR_ID} IN (${it.joinToString()})" } ?: LIVE
        val found = resolver.rows(instances(range), INSTANCE, where) { row -> row.map { read(it, zone) } }
            .filter { EventPlan.touches(it.start, it.end, range) }
            .sortedWith(compareBy({ it.start }, { it.end }, { it.row }))
        val reminders = reminders(found.map { it.row }.distinct())
        val series = series(found.filter { it.isRecurring }.map { it.series ?: it.row }.distinct(), zone)
        return found.map {
            val whole = series[it.series ?: it.row] ?: Series(it.start, it.days?.first, null)
            CalendarEvent(
                id = (it.series ?: it.row).toString(),
                calendarId = it.calendar.toString(),
                title = it.title,
                startsAt = it.start.toDouble(),
                endsAt = it.end.toDouble(),
                firstDay = it.days?.first?.text,
                lastDay = it.days?.second?.text,
                location = it.location,
                notes = it.notes,
                urlIOS = null,
                reminderMinutes = reminders[it.row].orEmpty().distinct().sorted(),
                timeZone = it.zone,
                recurring = it.isRecurring,
                repeats = whole.repeats,
                seriesStartsAt = whole.start.toDouble(),
                seriesFirstDay = whole.day?.text
            )
        }
    }

    /** The series with these IDs, with a query for each [MOST_IDS] of them. */
    private fun series(ids: List<Long>, zone: TimeZone): Map<Long, Series> {
        val found = HashMap<Long, Series>()
        for (some in ids.chunked(MOST_IDS)) {
            val where = "${Events._ID} IN (${some.joinToString()})"
            resolver.rows(Events.CONTENT_URI, TIMES, where) { row ->
                while (row.moveToNext()) {
                    val kept = kept(row, zone)
                    val day = if (kept.isAllDay) Day.ofUtc(kept.start) else null
                    found[row.getLong(0)] = Series(day?.start(zone) ?: kept.start, day, kept.repeats(zone))
                }
            }
        }
        return found
    }

    /** The times in a row that starts with [TIMES]. */
    fun kept(row: Cursor, zone: TimeZone): EventPlan.Kept {
        val start = row.getLong(1)
        val length = row.getString(3)?.let { EventPlan.length(it) } ?: 0L
        return EventPlan.Kept(
            isAllDay = row.getInt(4) != 0,
            start = start,
            end = if (row.isNull(2)) start + length else row.getLong(2),
            zone = row.getString(5)?.ifEmpty { null } ?: zone.id,
            rule = row.getString(6)?.ifEmpty { null },
            hasOtherTimes = !row.getString(7).isNullOrEmpty() || !row.getString(8).isNullOrEmpty()
        )
    }

    private fun read(row: Cursor, zone: TimeZone): Found {
        val begin = row.getLong(3)
        val end = row.getLong(4)
        // The stored end is the midnight after the last day; one that equals the start is the same day.
        val days = if (row.getInt(5) == 0) {
            null
        } else {
            Day.ofUtc(begin) to Day.ofUtc(maxOf(begin, end - 1))
        }
        // One time the user changed alone is an event of its own, with the series it came from.
        val series = if (row.isNull(10)) null else row.getLong(10)
        return Found(
            row = row.getLong(0),
            series = series,
            calendar = row.getLong(1),
            title = row.getString(2).orEmpty(),
            start = days?.first?.start(zone) ?: begin,
            end = days?.second?.end(zone) ?: end,
            days = days,
            location = row.getString(6)?.ifEmpty { null },
            notes = row.getString(7)?.ifEmpty { null },
            zone = if (days == null) row.getString(11)?.ifEmpty { null } else null,
            isRecurring = series != null || !row.getString(8).isNullOrEmpty() ||
                !row.getString(9).isNullOrEmpty()
        )
    }

    /** The reminders of all [events] with a query for each [MOST_IDS] of them. */
    private fun reminders(events: List<Long>): Map<Long, List<UInt>> {
        val found = HashMap<Long, MutableList<UInt>>()
        for (some in events.chunked(MOST_IDS)) {
            // -1 stands for the calendar's own default.
            val where =
                "${Reminders.EVENT_ID} IN (${some.joinToString()}) AND ${Reminders.MINUTES} >= 0 AND " +
                    ON_DEVICE
            val columns = arrayOf(Reminders.EVENT_ID, Reminders.MINUTES)
            resolver.rows(Reminders.CONTENT_URI, columns, where) { row ->
                while (row.moveToNext()) {
                    found.getOrPut(row.getLong(0)) { mutableListOf() } +=
                        row.getLong(1).toUInt()
                }
            }
        }
        return found
    }

    companion object {
        private const val MOST_IDS = 500

        /** The color of a calendar added without one. */
        private const val BLUE = 0x3478F6
        private const val OPAQUE = 0xFF shl 24

        /** Not deleted from its series. */
        const val LIVE = "(${Events.STATUS} IS NULL OR ${Events.STATUS} != ${Events.STATUS_CANCELED})"

        /** Emails and text messages are not the device's reminders. */
        const val ON_DEVICE =
            "${Reminders.METHOD} NOT IN (${Reminders.METHOD_EMAIL}, ${Reminders.METHOD_SMS})"

        private val TITLES: Collator get() = Collator.getInstance()

        private val CALENDAR = arrayOf(
            Calendars._ID,
            Calendars.CALENDAR_DISPLAY_NAME,
            Calendars.ACCOUNT_NAME,
            Calendars.ACCOUNT_TYPE,
            Calendars.CALENDAR_COLOR,
            Calendars.CALENDAR_ACCESS_LEVEL,
            Calendars.IS_PRIMARY,
            Calendars.VISIBLE
        )

        private val INSTANCE = arrayOf(
            Instances.EVENT_ID,
            Events.CALENDAR_ID,
            Events.TITLE,
            Instances.BEGIN,
            Instances.END,
            Events.ALL_DAY,
            Events.EVENT_LOCATION,
            Events.DESCRIPTION,
            Events.RRULE,
            Events.RDATE,
            Events.ORIGINAL_ID,
            Events.EVENT_TIMEZONE
        )

        val TIMES = arrayOf(
            Events._ID,
            Events.DTSTART,
            Events.DTEND,
            Events.DURATION,
            Events.ALL_DAY,
            Events.EVENT_TIMEZONE,
            Events.RRULE,
            Events.RDATE,
            Events.EXRULE
        )

        /**
         * Every time an event happens in [range] and a day around it, since an
         * all-day event is stored in UTC, up to 14 hours from the device's days.
         */
        fun instances(range: LongRange): Uri = Instances.CONTENT_URI.buildUpon().let {
            ContentUris.appendId(it, range.first - EventPlan.DAY_MS)
            ContentUris.appendId(it, range.last + EventPlan.DAY_MS)
            it.build()
        }
    }
}

internal fun <T> Cursor.map(read: (Cursor) -> T): List<T> = List(count) {
    moveToPosition(it)
    read(this)
}

internal fun <T> ContentResolver.rows(
    uri: Uri,
    columns: Array<String>,
    where: String? = null,
    order: String? = null,
    read: (Cursor) -> T
): T {
    val cursor = query(uri, columns, where, null, order)
        ?: throw CalendarError.Failed("The calendars did not answer.")
    return cursor.use(read)
}
