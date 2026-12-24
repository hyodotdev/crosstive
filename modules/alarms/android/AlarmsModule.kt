package io.github.hyodotdev.crosstive.alarms

import android.Manifest
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat
import io.github.hyodotdev.crosstive.CallOrder
import io.github.hyodotdev.crosstive.Crosstive
import java.util.Calendar
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow

/** The Kotlin implementation of the Alarms module, on exact alarms and a service that rings. */
class AlarmsModule : AlarmsSpec {
    private val context get() = Crosstive.applicationContext
    private val preferences get() = context.getSharedPreferences("crosstive.alarms.asked", 0)

    init {
        // A force stop clears the alarms, and Android tells nobody.
        AlarmBook.restore()
        AlarmSound.deleteUnused(AlarmBook.all())
    }

    override fun isAvailable(): Boolean = true

    override suspend fun permission(): AlarmPermission = when {
        AlarmBook.isExact() && canNotify() -> AlarmPermission.GRANTED
        preferences.getBoolean(ASKED, false) -> AlarmPermission.DENIED
        else -> AlarmPermission.NOT_ASKED
    }

    override suspend fun requestPermission(): AlarmPermission {
        if (permission() == AlarmPermission.GRANTED) return AlarmPermission.GRANTED
        // The user was not asked then, so it must not count as an answer.
        if (!Crosstive.canAskPermissions) throw AlarmsError.Failed("The app is not on screen.")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !canNotify()) {
            Crosstive.requestPermissions(Manifest.permission.POST_NOTIFICATIONS)
        }
        if (!AlarmBook.isExact() && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val screen = Intent(
                Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                Uri.fromParts("package", context.packageName, null)
            )
            val activity = Crosstive.currentActivity ?: throw AlarmsError.Failed("The app is not on screen.")
            activity.startActivity(screen)
            // Until the settings cover the app, and the user comes back from them.
            repeat(COVER_CHECKS) { if (Crosstive.currentActivity != null) delay(CHECK_MS) }
            while (Crosstive.currentActivity == null) delay(CHECK_MS)
        }
        preferences.edit().putBoolean(ASKED, true).apply()
        return permission()
    }

    override suspend fun setAlarm(alarm: Alarm, time: ClockTime) {
        val call = CallOrder.current()
        val hour = time.hour.toInt()
        val minute = time.minute.toInt()
        if (hour > 23 || minute > 59) {
            throw AlarmsError.InvalidInput("$hour:$minute is no time of the day.")
        }
        val kept = stored(alarm).copy(
            hour = hour,
            minute = minute,
            weekdays = time.weekdays.orEmpty().map(::calendarDay).distinct()
        )
        AlarmBook.put(kept.copy(nextMs = kept.nextRing(System.currentTimeMillis())), call)
    }

    override suspend fun setAlarmAt(alarm: Alarm, dateMs: Double) {
        if (!(dateMs > System.currentTimeMillis())) throw AlarmsError.InvalidInput("The date is over.")
        val call = CallOrder.current()
        AlarmBook.put(stored(alarm).copy(nextMs = dateMs.toLong()), call)
    }

    override suspend fun startTimer(alarm: Alarm, seconds: Double) {
        if (!(seconds >= 1 && seconds.isFinite())) {
            throw AlarmsError.InvalidInput("A timer runs for 1 second or more.")
        }
        val call = CallOrder.current()
        AlarmBook.run(stored(alarm), (seconds * 1000).toLong(), call)
    }

    override suspend fun pauseTimer(id: String) = found(AlarmBook.pause(id))

    override suspend fun resumeTimer(id: String) = found(AlarmBook.resume(id))

    override suspend fun stop(id: String) = found(AlarmBook.stop(id))

    override suspend fun remove(id: String) = AlarmBook.remove(id, CallOrder.current())

    override suspend fun all(): List<SetAlarm> = AlarmBook.all().map {
        val isWaiting = it.state == AlarmState.SCHEDULED || it.state == AlarmState.COUNTING_DOWN
        SetAlarm(it.id, it.title, it.state, if (isWaiting) it.nextMs.toDouble() else null)
    }

    override fun changed(): Flow<AlarmChange> = AlarmBook.changes.flow

    private fun found(isFound: Boolean) {
        if (!isFound) throw AlarmsError.NoSuchAlarm()
    }

    private fun canNotify() = NotificationManagerCompat.from(context).areNotificationsEnabled()

    /** Checks an alarm, and copies its sound. */
    private suspend fun stored(alarm: Alarm): StoredAlarm {
        if (alarm.id.isEmpty()) throw AlarmsError.InvalidInput("The id is empty.")
        if (alarm.title.isEmpty()) throw AlarmsError.InvalidInput("The title is empty.")
        alarm.color?.let {
            if (!COLOR.matches(it)) throw AlarmsError.InvalidInput("`$it` is no color such as #0A7A4B.")
        }
        if (!AlarmBook.isExact() || !canNotify()) throw AlarmsError.NotAllowed()
        val sound = AlarmSound.file(alarm.soundUri)
        // One that rings under this name is over.
        AlarmBook.find(alarm.id)?.let { RingService.silence(it.id) }
        return StoredAlarm(
            id = alarm.id,
            title = alarm.title,
            state = AlarmState.SCHEDULED,
            nextMs = 0,
            snoozeMinutes = alarm.snoozeMinutes?.toInt() ?: 0,
            sound = sound,
            color = alarm.color.orEmpty(),
            stopLabel = alarm.labels?.stop.orEmpty(),
            snoozeLabel = alarm.labels?.snooze.orEmpty(),
            pauseLabel = alarm.labels?.pause.orEmpty(),
            resumeLabel = alarm.labels?.resume.orEmpty(),
            pausedLabel = alarm.labels?.paused.orEmpty()
        )
    }

    private fun calendarDay(day: Weekday) = when (day) {
        Weekday.SUNDAY -> Calendar.SUNDAY
        Weekday.MONDAY -> Calendar.MONDAY
        Weekday.TUESDAY -> Calendar.TUESDAY
        Weekday.WEDNESDAY -> Calendar.WEDNESDAY
        Weekday.THURSDAY -> Calendar.THURSDAY
        Weekday.FRIDAY -> Calendar.FRIDAY
        Weekday.SATURDAY -> Calendar.SATURDAY
    }

    private companion object {
        val COLOR = Regex("#[0-9A-Fa-f]{6}")
        const val ASKED = "asked"
        const val CHECK_MS = 250L
        const val COVER_CHECKS = 12
    }
}
