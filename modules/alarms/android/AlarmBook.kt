package io.github.hyodotdev.crosstive.alarms

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import android.util.Log
import io.github.hyodotdev.crosstive.Broadcast
import io.github.hyodotdev.crosstive.Crosstive
import org.json.JSONException
import org.json.JSONObject

/**
 * The app's alarms: kept in its preferences, and set in the system. The module, the receiver, and
 * the screen share it, because an alarm rings without the module.
 */
internal object AlarmBook {
    private const val KEY = "alarms"
    private const val SCHEME = "crosstive-alarm"

    /** How late an alarm still rings, such as one whose time came while the app started. */
    private const val LATE_MS = 60_000L
    val changes = Broadcast<AlarmChange>(waits = true)
    private val context get() = Crosstive.applicationContext
    private val manager get() = context.getSystemService(AlarmManager::class.java)
    private val preferences
        get() = context.getSharedPreferences("crosstive.alarms", Context.MODE_PRIVATE)

    /** The last call that set or removed an alarm, by its ID. */
    private val done = mutableMapOf<String, Long>()

    /** Whether the system lets the app ring to the minute. */
    fun isExact() = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || manager.canScheduleExactAlarms()

    @Synchronized
    fun all(): List<StoredAlarm> {
        val json = read()
        return json.keys().asSequence().map { StoredAlarm.of(it, json.getJSONObject(it)) }.toList()
    }

    fun find(id: String): StoredAlarm? = all().find { it.id == id }

    /**
     * Keeps an alarm in the state it has now, and does what belongs to that state. A new one comes
     * with the [call] that sets it. It changes nothing when Android has no room for it, or when a later
     * call was done while its sound was copied.
     */
    @Synchronized
    fun put(alarm: StoredAlarm, call: Long? = null) {
        if (call != null && call < (done[alarm.id] ?: 0)) return
        val before = find(alarm.id)
        keep(alarm)
        val isArmed = when (alarm.state) {
            AlarmState.SCHEDULED, AlarmState.COUNTING_DOWN -> true

            // Its next day is set already, also for an app that ends while it rings.
            AlarmState.RINGING -> alarm.weekdays.isNotEmpty()

            AlarmState.PAUSED -> false
        }
        if (!isArmed) {
            manager.cancel(intent(AlarmReceiver.RING, alarm.id))
        } else if (!arm(alarm) && call != null) {
            if (before == null) forget(alarm.id) else keep(before)
            throw AlarmsError.TooMany()
        }
        if (call != null) done[alarm.id] = call
        AlarmNotices.show(alarm)
        changes.send(AlarmChange(alarm.id, alarm.state))
    }

    /** Lets the time of a timer or a snooze run for [leftMs]. */
    fun run(alarm: StoredAlarm, leftMs: Long, call: Long? = null) = put(running(alarm, leftMs), call)

    @Synchronized
    fun remove(id: String, call: Long? = null) {
        if (call != null) done[id] = call
        if (!forget(id)) return
        manager.cancel(intent(AlarmReceiver.RING, id))
        AlarmNotices.hide(id)
        RingService.silence(id)
        changes.send(AlarmChange(id, null))
    }

    /** Its time came. */
    @Synchronized
    fun ring(id: String) {
        val alarm = find(id) ?: return
        if (alarm.state == AlarmState.PAUSED || RingService.isRinging(id)) return
        if (alarm.state == AlarmState.COUNTING_DOWN) {
            // Somebody set the clock forward, which brings every alarm early.
            val leftMs = left(alarm)
            if (leftMs > 1000) return run(alarm, leftMs)
        }
        // The app set a later time while Android already told of the old one.
        if (alarm.state == AlarmState.SCHEDULED && alarm.nextMs - now() > 1000) return
        // Two alarms at once would ring over each other: the newer one counts.
        all().filter { it.state == AlarmState.RINGING }.forEach { stop(it.id) }
        val nextMs = if (alarm.weekdays.isEmpty()) alarm.nextMs else alarm.nextRing(now())
        put(alarm.copy(state = AlarmState.RINGING, nextMs = nextMs))
        RingService.ring(id)
    }

    /** Silences one that rings. It is over then, or waits for its next day. */
    @Synchronized
    fun stop(id: String): Boolean {
        val alarm = find(id)?.takeIf { it.state == AlarmState.RINGING } ?: return false
        finish(alarm)
        return true
    }

    /** Ends the time of a timer or a snooze. A weekly alarm waits for its next day. */
    @Synchronized
    fun end(id: String) {
        find(id)?.takeIf { it.state != AlarmState.SCHEDULED }?.let(::finish)
    }

    private fun finish(alarm: StoredAlarm) {
        if (alarm.weekdays.isEmpty()) return remove(alarm.id)
        RingService.silence(alarm.id)
        put(alarm.copy(state = AlarmState.SCHEDULED, nextMs = alarm.nextRing(now())))
    }

    @Synchronized
    fun snooze(id: String) {
        val alarm = find(id)?.takeIf { it.state == AlarmState.RINGING && it.snoozeMinutes > 0 } ?: return
        RingService.silence(id)
        run(alarm, alarm.snoozeMinutes * 60_000L)
    }

    @Synchronized
    fun pause(id: String): Boolean {
        val alarm = find(id)?.takeIf { it.state == AlarmState.COUNTING_DOWN } ?: return false
        put(alarm.copy(state = AlarmState.PAUSED, leftMs = maxOf(left(alarm), 1000)))
        return true
    }

    @Synchronized
    fun resume(id: String): Boolean {
        val alarm = find(id)?.takeIf { it.state == AlarmState.PAUSED } ?: return false
        run(alarm, alarm.leftMs)
        return true
    }

    /**
     * Sets the alarms again: a restart, an update, and a force stop clear them, and another clock
     * moves them. One that ran out meanwhile is over.
     */
    @Synchronized
    fun restore() {
        for (alarm in all()) {
            when (alarm.state) {
                AlarmState.SCHEDULED -> {
                    val lateMs = now() - alarm.nextMs
                    when {
                        // It may be on its way to the receiver now.
                        lateMs in 0..LATE_MS -> arm(alarm)

                        lateMs > 0 && alarm.weekdays.isEmpty() -> remove(alarm.id)

                        else -> renew(alarm.copy(nextMs = alarm.nextRing(now())))
                    }
                }

                AlarmState.COUNTING_DOWN -> {
                    val leftMs = left(alarm)
                    if (leftMs < -LATE_MS) finish(alarm) else renew(running(alarm, leftMs))
                }

                // The app or the phone went off while it rang.
                AlarmState.RINGING -> if (!RingService.isRinging(alarm.id)) finish(alarm)

                AlarmState.PAUSED -> Unit
            }
            find(alarm.id)?.let(AlarmNotices::show)
        }
    }

    /** Sets an alarm at another time, which is no change that the app hears of. */
    private fun renew(alarm: StoredAlarm) {
        keep(alarm)
        arm(alarm)
    }

    /** The end on both clocks: the user may change the one, and a restart begins the other anew. */
    private fun running(alarm: StoredAlarm, leftMs: Long) = alarm.copy(
        state = AlarmState.COUNTING_DOWN,
        nextMs = now() + leftMs,
        endMs = SystemClock.elapsedRealtime() + leftMs,
        boot = boot()
    )

    /** How long the time of [alarm] still runs. */
    private fun left(alarm: StoredAlarm): Long =
        if (alarm.boot == boot()) alarm.endMs - SystemClock.elapsedRealtime() else alarm.nextMs - now()

    /** How often the phone was started. */
    private fun boot(): Int = Settings.Global.getInt(context.contentResolver, Settings.Global.BOOT_COUNT, 0)

    /** Returns whether Android had room: it takes 500 alarms of an app. */
    private fun arm(alarm: StoredAlarm): Boolean {
        val screen = Crosstive.launchIntent()?.let {
            PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_IMMUTABLE)
        }
        try {
            manager.setAlarmClock(
                AlarmManager.AlarmClockInfo(alarm.nextMs, screen),
                intent(AlarmReceiver.RING, alarm.id)
            )
        } catch (_: SecurityException) {
            // The user took the permission back. Its return sets the alarm again.
        } catch (error: IllegalStateException) {
            Log.w("Crosstive", "Android takes no more alarms", error)
            return false
        }
        return true
    }

    /** What a button or a time that came sends to [AlarmReceiver]. */
    fun intent(action: String, id: String): PendingIntent = PendingIntent.getBroadcast(
        context,
        0,
        Intent(context, AlarmReceiver::class.java)
            .setAction(action)
            .setData(Uri.fromParts(SCHEME, id, null))
            // In time also while the phone has other work.
            .addFlags(Intent.FLAG_RECEIVER_FOREGROUND),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    )

    fun id(intent: Intent): String? = intent.data?.takeIf { it.scheme == SCHEME }?.schemeSpecificPart

    private fun now() = System.currentTimeMillis()

    /** Returns whether there was one. */
    private fun forget(id: String): Boolean {
        val json = read()
        if (json.remove(id) == null) return false
        write(json)
        return true
    }

    private fun keep(alarm: StoredAlarm) = write(read().put(alarm.id, alarm.json()))

    private fun read(): JSONObject = try {
        JSONObject(preferences.getString(KEY, null) ?: "{}")
    } catch (_: JSONException) {
        JSONObject()
    }

    private fun write(alarms: JSONObject) = preferences.edit().putString(KEY, alarms.toString()).apply()
}
