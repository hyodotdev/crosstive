package io.github.hyodotdev.crosstive.calendar

import android.Manifest
import android.content.OperationApplicationException
import android.os.RemoteException
import io.github.hyodotdev.crosstive.Crosstive
import io.github.hyodotdev.crosstive.PermissionAccess
import java.util.TimeZone
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the Calendar module. */
class CalendarModule : CalendarSpec {
    private val context get() = Crosstive.applicationContext
    private val events by lazy { DeviceEvents(context.contentResolver) }
    private val writer by lazy { EventWriter(context.contentResolver, events) }
    private val screen = EventScreen()

    override suspend fun showNew(event: EventDetails): Boolean? {
        screen.create(event, EventPlan(event, TimeZone.getDefault()))
        return null
    }

    override suspend fun requestPermission(): CalendarPermission {
        if (access() != CalendarPermission.GRANTED) {
            if (!Crosstive.canAskPermissions) throw CalendarError.Busy()
            Crosstive.requestPermissions(READ, WRITE)
        }
        return access()
    }

    override suspend fun permission(): CalendarPermission = access()

    override suspend fun calendars(): List<DeviceCalendar> = allowed { events.calendars() }

    override suspend fun addCalendar(calendar: NewCalendar): String {
        val color = EventPlan.color(calendar)
        return allowed { events.addCalendar(calendar, color, context.packageName) }
    }

    override suspend fun removeCalendar(id: String) = allowed {
        events.removeCalendar(id, context.packageName)
    }

    override suspend fun events(query: EventQuery): List<CalendarEvent> {
        val range = EventPlan.range(query)
        return allowed { events.find(range, query.calendarIds, TimeZone.getDefault()) }
    }

    override suspend fun add(event: EventDetails): String {
        if (event.title == null) throw CalendarError.InvalidInput("`title` is missing.")
        val plan = EventPlan(event, TimeZone.getDefault())
        return allowed { writer.add(event, plan) }
    }

    override suspend fun update(id: String, event: EventDetails, options: OccurrenceOptions): String {
        EventPlan.check(event, options)
        return allowed { writer.update(id, event, options, TimeZone.getDefault()) }
    }

    override suspend fun remove(id: String, options: OccurrenceOptions) {
        EventPlan.at(options)
        allowed { writer.remove(id, options, TimeZone.getDefault()) }
    }

    private fun access(): CalendarPermission = when (Crosstive.permissionAccess(READ, WRITE)) {
        PermissionAccess.GRANTED -> CalendarPermission.GRANTED
        PermissionAccess.DENIED -> CalendarPermission.DENIED
        PermissionAccess.NOT_ASKED -> CalendarPermission.NOT_ASKED
    }

    private suspend fun <T> allowed(work: () -> T): T {
        if (access() != CalendarPermission.GRANTED) throw CalendarError.PermissionDenied()
        return withContext(Dispatchers.IO) {
            try {
                work()
            } catch (error: CalendarError) {
                throw error
            } catch (_: SecurityException) {
                throw CalendarError.PermissionDenied()
            } catch (error: Exception) {
                when (error) {
                    is RemoteException, is OperationApplicationException, is RuntimeException ->
                        throw CalendarError.Failed(error.message ?: error.toString())

                    else -> throw error
                }
            }
        }
    }

    private companion object {
        const val READ = Manifest.permission.READ_CALENDAR
        const val WRITE = Manifest.permission.WRITE_CALENDAR
    }
}
