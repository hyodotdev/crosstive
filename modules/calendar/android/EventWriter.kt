package io.github.hyodotdev.crosstive.calendar

import android.content.ContentProviderOperation
import android.content.ContentProviderOperation.newDelete
import android.content.ContentProviderOperation.newInsert
import android.content.ContentProviderOperation.newUpdate
import android.content.ContentResolver
import android.content.ContentUris
import android.content.ContentValues
import android.database.DatabaseUtils
import android.net.Uri
import android.provider.CalendarContract
import android.provider.CalendarContract.Attendees
import android.provider.CalendarContract.Calendars
import android.provider.CalendarContract.Events
import android.provider.CalendarContract.Instances
import android.provider.CalendarContract.Reminders
import java.util.TimeZone

/** Writes the events that [DeviceEvents] reads. */
internal class EventWriter(private val resolver: ContentResolver, private val events: DeviceEvents) {
    /** An event as it is before a change. */
    private class Stored(
        val row: Long,
        val calendar: Long,
        val kept: EventPlan.Kept,
        /** Whether its account knows it. Android ties the rows of single times only to such a series. */
        val isSynced: Boolean,
        /** Its `RDATE` and `EXDATE`: the times beside its rule, and the ones left out. */
        val extra: List<Long>,
        val skipped: List<Long>
    )

    /** The row of a time that was changed or deleted alone. [original] is when its series has it. */
    private class Detached(
        val row: Long,
        val original: Long,
        val isDeleted: Boolean,
        val start: Long,
        val end: Long,
        val isAllDay: Boolean
    )

    /** One time a series has, and its own row if it was changed alone. */
    private class Occurrence(val original: Long, val own: Long?)

    fun add(event: EventDetails, plan: EventPlan): String {
        val operations = arrayListOf(
            newInsert(Events.CONTENT_URI)
                .withValues(values(event, plan))
                .withValue(Events.CALENDAR_ID, events.target(event.calendarId))
                .build()
        )
        addReminders(operations, plan)
        return apply(operations).toString()
    }

    fun update(id: String, event: EventDetails, options: OccurrenceOptions, zone: TimeZone): String {
        val stored = stored(id, zone)
        val time = occurrence(stored, options, zone)
        return when {
            time == null -> updateAll(stored, event, zone)
            options.following == true -> split(stored, time.original, event, zone)
            else -> updateOne(stored, time, event, zone)
        }.toString()
    }

    fun remove(id: String, options: OccurrenceOptions, zone: TimeZone) {
        val stored = stored(id, zone)
        val time = occurrence(stored, options, zone)
        val operations = when {
            time == null -> arrayListOf(
                deleteDetached(stored, Long.MIN_VALUE),
                newDelete(uri(stored.row)).build()
            )

            options.following == true -> end(stored, time.original)

            time.own != null -> arrayListOf(
                newUpdate(uri(time.own)).withValue(Events.STATUS, Events.STATUS_CANCELED).build()
            )

            stored.isSynced -> arrayListOf(
                detached(stored, time.original).withValue(Events.STATUS, Events.STATUS_CANCELED).build()
            )

            else -> arrayListOf(skip(stored, time.original))
        }
        apply(operations)
        refresh(stored)
    }

    private fun updateAll(stored: Stored, event: EventDetails, zone: TimeZone): Long {
        val plan = EventPlan(event, zone, stored.kept)
        val calendar = event.calendarId?.let(events::target) ?: stored.calendar
        if (calendar != stored.calendar) {
            val operations = copy(stored, stored.kept.start, event, plan, calendar)
            operations += deleteDetached(stored, Long.MIN_VALUE)
            operations += newDelete(uri(stored.row)).build()
            return apply(operations)
        }
        val operations = ArrayList<ContentProviderOperation>()
        val changes = values(event, plan)
        if (stored.kept.isRepeating && !plan.isRepeating) {
            operations += deleteDetached(stored, Long.MIN_VALUE)
        } else if (stored.kept.isRepeating && plan.changesTimes) {
            detached(stored).mapTo(operations) { follow(it, stored, plan) }
            changes.put(Events.EXDATE, EventPlan.column(stored.skipped.map(plan::moved), plan.isAllDay))
            if (event.repeats == null) {
                changes.put(Events.RDATE, EventPlan.column(stored.extra.map(plan::moved), plan.isAllDay))
            }
        }
        change(operations, stored.row, changes, plan)
        apply(operations)
        refresh(stored)
        return stored.row
    }

    /** Ties a time changed or deleted alone to the time its series has now. */
    private fun follow(time: Detached, stored: Stored, plan: EventPlan): ContentProviderOperation {
        val original = plan.moved(time.original)
        val changes = ContentValues().apply {
            put(Events.ORIGINAL_INSTANCE_TIME, original)
            put(Events.ORIGINAL_ALL_DAY, if (plan.isAllDay) 1 else 0)
        }
        // One that still has the times of its series, such as with another title, goes with it.
        val hasOwnTimes = time.start != time.original || time.isAllDay != stored.kept.isAllDay ||
            time.end - time.start != stored.kept.end - stored.kept.start
        if (!time.isDeleted && !hasOwnTimes) {
            changes.put(Events.ALL_DAY, if (plan.isAllDay) 1 else 0)
            changes.put(Events.DTSTART, original)
            changes.put(Events.DTEND, original + plan.end - plan.start)
            changes.putNull(Events.DURATION)
            changes.put(Events.EVENT_TIMEZONE, plan.zone)
        }
        return newUpdate(uri(time.row)).withValues(changes).build()
    }

    private fun updateOne(stored: Stored, time: Occurrence, event: EventDetails, zone: TimeZone): Long {
        val kept = if (time.own == null) {
            stored.kept.at(time.original, rule = null, hasOtherTimes = false)
        } else {
            stored(time.own.toString(), zone).kept
        }
        val plan = EventPlan(event, zone, kept)
        val changes = values(event, plan)
        if (changes.size() == 0 && plan.reminders == null) return stored.row
        val operations = ArrayList<ContentProviderOperation>()
        change(operations, time.own ?: detach(stored, time.original), changes, plan)
        apply(operations)
        return stored.row
    }

    /** Gives one time a row of its own, still like the others, and returns the row. */
    private fun detach(stored: Stored, original: Long): Long {
        val operations = arrayListOf(detached(stored, original).build())
        if (!stored.isSynced) operations += skip(stored, original)
        return apply(operations).also { refresh(stored) }
    }

    /** Ends the series before [original], where a new one with the changes starts, and returns that one. */
    private fun split(stored: Stored, original: Long, event: EventDetails, zone: TimeZone): Long {
        val rule = stored.kept.rule?.let {
            if (EventPlan.hasCount(it)) EventPlan.after(it, timesBefore(stored, original)) else it
        }
        val kept = stored.kept.at(original, rule, stored.kept.hasOtherTimes)
        val plan = EventPlan(event, zone, kept)
        if (values(event, plan).size() == 0 && plan.reminders == null) return stored.row
        val operations = copy(stored, original, event, plan, stored.calendar)
        operations += end(stored, original)
        return apply(operations).also { refresh(stored) }
    }

    /**
     * A new event with the changes and what [stored] has from [start] on. Times deleted alone stay
     * deleted, and ones changed alone are like the others again.
     */
    private fun copy(
        stored: Stored,
        start: Long,
        event: EventDetails,
        plan: EventPlan,
        calendar: Long
    ): ArrayList<ContentProviderOperation> {
        val row = resolver.rows(uri(stored.row), COPIED) {
            if (!it.moveToFirst()) throw CalendarError.NotFound()
            ContentValues().apply { DatabaseUtils.cursorRowToContentValues(it, this) }
        }
        // Another account has other colors.
        if (calendar != stored.calendar) row.remove(Events.EVENT_COLOR_KEY)
        row.put(Events.CALENDAR_ID, calendar)

        fun column(times: List<Long>) =
            EventPlan.column(times.filter { it >= start }.map(plan::moved), plan.isAllDay)
        row.put(Events.RDATE, column(stored.extra))
        if (plan.isRepeating) {
            val (deleted, changed) = detached(stored).partition { it.isDeleted }
            val skipped = stored.skipped - changed.map { it.original }.toSet() + deleted.map { it.original }
            row.put(Events.EXDATE, column(skipped))
        }
        row.putAll(values(event, plan))
        row.putAll(times(event, plan))
        val operations = arrayListOf(newInsert(Events.CONTENT_URI).withValues(row).build())
        val some = if (plan.reminders == null) "" else " AND NOT (${DeviceEvents.ON_DEVICE})"
        val reminders = "${Reminders.EVENT_ID} = ${stored.row}$some"
        copyRows(operations, Reminders.CONTENT_URI, arrayOf(Reminders.MINUTES, Reminders.METHOD), reminders)
        // Another account has other guests.
        if (calendar == stored.calendar) {
            val guests = "${Attendees.EVENT_ID} = ${stored.row}"
            copyRows(operations, Attendees.CONTENT_URI, GUEST, guests)
        }
        addReminders(operations, plan)
        return operations
    }

    /** Copies rows of an event to the event that is inserted first. */
    private fun copyRows(
        operations: ArrayList<ContentProviderOperation>,
        uri: Uri,
        columns: Array<String>,
        where: String
    ) = resolver.rows(uri, columns, where) {
        while (it.moveToNext()) {
            val row = ContentValues().apply { DatabaseUtils.cursorRowToContentValues(it, this) }
            operations += newInsert(uri).withValues(row)
                .withValueBackReference(Reminders.EVENT_ID, 0)
                .build()
        }
    }

    /** Leaves out the times of a series from [original] on. */
    private fun end(stored: Stored, original: Long) = arrayListOf(
        deleteDetached(stored, original),
        series(
            stored,
            stored.kept.rule?.let { EventPlan.ended(it, original, stored.kept.isAllDay) },
            stored.extra.filter { it < original },
            stored.skipped.filter { it < original }
        )
    )

    /** Leaves out one time of a series that no account knows. */
    private fun skip(stored: Stored, original: Long) =
        series(stored, stored.kept.rule, stored.extra, stored.skipped + original)

    /** Android lists the times of a series again only when it gets the start and what repeats it. */
    private fun series(stored: Stored, rule: String?, extra: List<Long>, skipped: List<Long>) =
        newUpdate(uri(stored.row))
            .withValue(Events.DTSTART, stored.kept.start)
            .withValue(Events.RRULE, rule)
            .withValue(Events.RDATE, EventPlan.column(extra, stored.kept.isAllDay))
            .withValue(Events.EXDATE, EventPlan.column(skipped, stored.kept.isAllDay))
            .build()

    /** Copies one time of a series, with its guests and reminders, into a row that stands for it. */
    private fun detached(stored: Stored, original: Long) =
        newInsert(ContentUris.withAppendedId(Events.CONTENT_EXCEPTION_URI, stored.row))
            .withValue(Events.ORIGINAL_INSTANCE_TIME, original)

    private fun deleteDetached(stored: Stored, from: Long): ContentProviderOperation {
        val where = "${Events.ORIGINAL_ID} = ${stored.row} AND ${Events.ORIGINAL_INSTANCE_TIME} >= $from"
        return newDelete(Events.CONTENT_URI).withSelection(where, null).build()
    }

    /**
     * A change to a series that no account knows drops the times changed alone from Android's list of
     * what happens when. Writing their times again puts them back.
     */
    private fun refresh(stored: Stored) {
        if (stored.isSynced || !stored.kept.isRepeating) return
        val operations = detached(stored).filterNot { it.isDeleted }.mapTo(ArrayList()) {
            newUpdate(uri(it.row))
                .withValue(Events.DTSTART, it.start)
                .withValue(Events.DTEND, it.end)
                .withValue(Events.ALL_DAY, if (it.isAllDay) 1 else 0)
                .build()
        }
        apply(operations)
    }

    private fun detached(stored: Stored): List<Detached> {
        val where = "${Events.ORIGINAL_ID} = ${stored.row} AND ${Events.ORIGINAL_INSTANCE_TIME} IS NOT NULL"
        return resolver.rows(Events.CONTENT_URI, DETACHED, where) { row ->
            row.map {
                Detached(
                    row = it.getLong(0),
                    original = it.getLong(1),
                    isDeleted = it.getInt(2) != 0 ||
                        (!it.isNull(3) && it.getInt(3) == Events.STATUS_CANCELED),
                    start = it.getLong(4),
                    end = it.getLong(5),
                    isAllDay = it.getInt(6) != 0
                )
            }
        }
    }

    /** How many times the rule of a series gives before [end], with those changed or deleted alone. */
    private fun timesBefore(stored: Stored, end: Long): Int {
        val uri = DeviceEvents.instances(stored.kept.start..end)
        val where = "${Instances.EVENT_ID} = ${stored.row}"
        val listed = resolver.rows(uri, arrayOf(Instances.BEGIN), where) { row -> row.map { it.getLong(0) } }
        val others = stored.skipped + detached(stored).map { it.original }
        return (listed + others).filter { it < end && it !in stored.extra }.distinct().size
    }

    /** The time [options] names, or `null` when every time is to change. */
    private fun occurrence(stored: Stored, options: OccurrenceOptions, zone: TimeZone): Occurrence? {
        val at = EventPlan.at(options) ?: return null
        val where = "${DeviceEvents.LIVE} AND " +
            "(${Instances.EVENT_ID} = ${stored.row} OR ${Events.ORIGINAL_ID} = ${stored.row})"
        val found = resolver.rows(DeviceEvents.instances(at..at), OCCURRENCE, where) { row ->
            row.map {
                val begin = it.getLong(1)
                val start = if (it.getInt(2) != 0) Day.ofUtc(begin).start(zone) else begin
                val own = it.getLong(0).takeIf { id -> id != stored.row }
                if (start == at) Occurrence(if (own == null) begin else it.getLong(3), own) else null
            }
        }.firstNotNullOfOrNull { it } ?: throw CalendarError.NotFound()
        val isFirst = found.original == stored.kept.start && options.following == true
        return found.takeUnless { !stored.kept.isRepeating || isFirst }
    }

    /** The event with this ID, which the app can change. */
    private fun stored(id: String, zone: TimeZone): Stored {
        val number = id.toLongOrNull() ?: throw CalendarError.NotFound()
        // A deleted event stays until its account hears of it.
        val where = "${Events._ID} = $number AND ${Events.DELETED} = 0"
        return resolver.rows(Events.CONTENT_URI, DeviceEvents.TIMES + STORED, where) { row ->
            if (!row.moveToFirst()) throw CalendarError.NotFound()

            fun text(column: String) = row.getString(row.getColumnIndexOrThrow(column))

            fun number(column: String) = row.getLong(row.getColumnIndexOrThrow(column))
            if (number(Events.CALENDAR_ACCESS_LEVEL) < Calendars.CAL_ACCESS_CONTRIBUTOR) {
                throw CalendarError.ReadOnly()
            }
            Stored(
                row = number,
                calendar = number(Events.CALENDAR_ID),
                kept = events.kept(row, zone),
                isSynced = !text(Events._SYNC_ID).isNullOrEmpty(),
                extra = EventPlan.times(text(Events.RDATE)),
                skipped = EventPlan.times(text(Events.EXDATE))
            )
        }
    }

    /** Changes one row, and its reminders if the plan has some. */
    private fun change(
        operations: ArrayList<ContentProviderOperation>,
        row: Long,
        changes: ContentValues,
        plan: EventPlan
    ) {
        if (changes.size() > 0) operations += newUpdate(uri(row)).withValues(changes).build()
        if (plan.reminders == null) return
        // Emails and text messages, which `events` does not show, stay.
        operations += newDelete(Reminders.CONTENT_URI)
            .withSelection("${Reminders.EVENT_ID} = $row AND ${DeviceEvents.ON_DEVICE}", null)
            .build()
        plan.reminders.mapTo(operations) { reminder(it).withValue(Reminders.EVENT_ID, row).build() }
    }

    /** The reminders of the event that is inserted first. */
    private fun addReminders(operations: ArrayList<ContentProviderOperation>, plan: EventPlan) {
        plan.reminders?.mapTo(operations) {
            reminder(it).withValueBackReference(Reminders.EVENT_ID, 0).build()
        }
    }

    private fun reminder(minutes: UInt) = newInsert(Reminders.CONTENT_URI)
        .withValue(Reminders.MINUTES, minutes.toLong())
        .withValue(Reminders.METHOD, Reminders.METHOD_ALERT)

    /** The columns for the fields [event] has, but not its calendar. An empty text clears one. */
    private fun values(event: EventDetails, plan: EventPlan) = ContentValues().apply {
        event.title?.let { put(Events.TITLE, it) }
        event.location?.let { put(Events.EVENT_LOCATION, it.ifEmpty { null }) }
        event.notes?.let { put(Events.DESCRIPTION, it.ifEmpty { null }) }
        if (plan.changesTimes) putAll(times(event, plan))
    }

    /** Every column of the times, so nothing of the old ones stays, but for the times left out. */
    private fun times(event: EventDetails, plan: EventPlan) = ContentValues().apply {
        put(Events.ALL_DAY, if (plan.isAllDay) 1 else 0)
        put(Events.DTSTART, plan.start)
        put(Events.EVENT_TIMEZONE, plan.zone)
        putNull(Events.EVENT_END_TIMEZONE)
        // Android takes an end for one event and a duration for a repeating one, never both.
        put(Events.DTEND, if (plan.isRepeating) null else plan.end)
        put(Events.DURATION, if (plan.isRepeating) plan.duration else null)
        put(Events.RRULE, plan.rule)
        if (event.repeats != null) {
            putNull(Events.RDATE)
            putNull(Events.EXRULE)
        }
        if (!plan.isRepeating) putNull(Events.EXDATE)
    }

    private fun uri(row: Long): Uri = ContentUris.withAppendedId(Events.CONTENT_URI, row)

    /**
     * Applies all [operations] or none, and returns the ID of the row the first one inserts,
     * or -1 when it inserts none.
     */
    private fun apply(operations: ArrayList<ContentProviderOperation>): Long {
        if (operations.isEmpty()) return -1
        val results = resolver.applyBatch(CalendarContract.AUTHORITY, operations)
        return results.first().uri?.let(ContentUris::parseId) ?: -1
    }

    private companion object {
        val OCCURRENCE = arrayOf(
            Instances.EVENT_ID,
            Instances.BEGIN,
            Events.ALL_DAY,
            Events.ORIGINAL_INSTANCE_TIME
        )

        val DETACHED = arrayOf(
            Events._ID,
            Events.ORIGINAL_INSTANCE_TIME,
            Events.DELETED,
            Events.STATUS,
            Events.DTSTART,
            Events.DTEND,
            Events.ALL_DAY
        )

        /** What an event has beside its times. */
        val STORED = arrayOf(
            Events.CALENDAR_ID,
            Events.CALENDAR_ACCESS_LEVEL,
            Events._SYNC_ID,
            Events.EXDATE
        )

        val GUEST = arrayOf(
            Attendees.ATTENDEE_NAME,
            Attendees.ATTENDEE_EMAIL,
            Attendees.ATTENDEE_RELATIONSHIP,
            Attendees.ATTENDEE_TYPE,
            Attendees.ATTENDEE_STATUS
        )

        /** What a copy of an event keeps beside its times. */
        val COPIED = arrayOf(
            Events.TITLE,
            Events.EVENT_LOCATION,
            Events.DESCRIPTION,
            Events.EXRULE,
            Events.AVAILABILITY,
            Events.ACCESS_LEVEL,
            Events.STATUS,
            Events.EVENT_COLOR,
            Events.EVENT_COLOR_KEY,
            Events.GUESTS_CAN_MODIFY,
            Events.GUESTS_CAN_INVITE_OTHERS,
            Events.GUESTS_CAN_SEE_GUESTS
        )
    }
}
