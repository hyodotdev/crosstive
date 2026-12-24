package io.github.hyodotdev.crosstive.calendar

import android.content.ActivityNotFoundException
import android.content.Intent
import android.provider.CalendarContract
import android.provider.CalendarContract.Events
import android.view.ViewTreeObserver.OnWindowFocusChangeListener
import androidx.activity.ComponentActivity
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import io.github.hyodotdev.crosstive.Crosstive
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.withContext

/** The calendar app's own form for a new event, one at a time. */
internal class EventScreen {
    /** Held while the form is open. */
    private val open = Mutex()

    /** Opens the form filled in, and returns when the user is back. */
    suspend fun create(event: EventDetails, plan: EventPlan) {
        val intent = Intent(Intent.ACTION_INSERT, Events.CONTENT_URI)
            .putExtra(Events.TITLE, event.title)
            .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, plan.start)
            .putExtra(CalendarContract.EXTRA_EVENT_END_TIME, plan.end)
            .putExtra(CalendarContract.EXTRA_EVENT_ALL_DAY, plan.isAllDay)
            .putExtra(Events.EVENT_TIMEZONE, plan.zone)
            .putExtra(Events.EVENT_LOCATION, event.location)
            .putExtra(Events.DESCRIPTION, event.notes)
            .putExtra(Events.RRULE, plan.rule)
        event.calendarId?.toLongOrNull()?.let { intent.putExtra(Events.CALENDAR_ID, it) }
        if (!open.tryLock()) throw CalendarError.Busy()
        try {
            show(intent)
        } finally {
            open.unlock()
        }
    }

    /** Waits for the user. An activity result cannot tell: an app in its own task answers at once. */
    private suspend fun show(intent: Intent) = withContext(Dispatchers.Main) {
        val activity = Crosstive.currentActivity as? ComponentActivity ?: throw CalendarError.Busy()
        val back = CompletableDeferred<Unit>()
        var paused = false
        val lifecycle = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_PAUSE -> paused = true

                Lifecycle.Event.ON_RESUME -> if (paused) back.complete(Unit)

                // A new activity takes over, which this observer never hears from.
                Lifecycle.Event.ON_DESTROY -> back.complete(Unit)

                else -> Unit
            }
        }
        var away = false
        // In split screen this activity stays resumed beside the other app and only loses the focus.
        val focus = OnWindowFocusChangeListener { focused ->
            if (!focused) {
                away = true
            } else if (away && !paused) {
                back.complete(Unit)
            }
        }
        val window = activity.window.decorView
        activity.lifecycle.addObserver(lifecycle)
        window.viewTreeObserver.addOnWindowFocusChangeListener(focus)
        try {
            activity.startActivity(intent)
            back.await()
        } catch (_: ActivityNotFoundException) {
            throw CalendarError.Failed("The device has no calendar app.")
        } catch (error: SecurityException) {
            throw CalendarError.Failed(error.toString())
        } finally {
            activity.lifecycle.removeObserver(lifecycle)
            window.viewTreeObserver.removeOnWindowFocusChangeListener(focus)
        }
    }
}
