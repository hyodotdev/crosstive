package io.github.hyodotdev.crosstive.alarms

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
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
    val changes = Broadcast<AlarmChange>(waits = true)
    private val context get() = Crosstive.applicationContext
    private val manager get() = context.getSystemService(AlarmManager::class.java)
    private val preferences
        get() = context.getSharedPreferences("crosstive.alarms", Context.MODE_PRIVATE)

    /** Whether the system lets the app ring to the minute. */
    fun isExact() = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || manager.canScheduleExactAlarms()

    @Synchronized
    fun all(): List<StoredAlarm> {
        val json = read()
        return json.keys().asSequence().map { StoredAlarm.of(it, json.getJSONObject(it)) }.toList()
    }

    fun find(id: String): StoredAlarm? = all().find { it.id == id }

    /** Keeps an alarm in the state it has now, and does what belongs to that state. */
    fun put(alarm: StoredAlarm) {
        synchronized(this) { write(read().put(alarm.id, alarm.json())) }
        when (alarm.state) {
            AlarmState.SCHEDULED, AlarmState.COUNTING_DOWN -> arm(alarm)
            AlarmState.PAUSED, AlarmState.RINGING -> manager.cancel(intent(AlarmReceiver.RING, alarm.id))
        }
        AlarmNotices.show(alarm)
        changes.send(AlarmChange(alarm.id, alarm.state))
    }

    fun remove(id: String) {
        val known = synchronized(this) {
            val json = read()
            (json.remove(id) != null).also { write(json) }
        }
        if (!known) return
        manager.cancel(intent(AlarmReceiver.RING, id))
        AlarmNotices.hide(id)
        RingService.silence(id)
        changes.send(AlarmChange(id, null))
    }

    /** Its time came. */
    fun ring(id: String) {
        val alarm = find(id) ?: return
        if (alarm.state != AlarmState.SCHEDULED && alarm.state != AlarmState.COUNTING_DOWN) return
        // Two alarms at once would ring over each other: the newer one counts.
        all().filter { it.state == AlarmState.RINGING }.forEach { stop(it.id) }
        put(alarm.copy(state = AlarmState.RINGING))
        RingService.ring(id)
    }

    /** Silences one that rings. It is over then, or waits for its next day. */
    fun stop(id: String): Boolean {
        val alarm = find(id)?.takeIf { it.state == AlarmState.RINGING } ?: return false
        if (alarm.weekdays.isEmpty()) {
            remove(id)
        } else {
            RingService.silence(id)
            put(alarm.copy(state = AlarmState.SCHEDULED, nextMs = alarm.nextRing(now())))
        }
        return true
    }

    fun snooze(id: String) {
        val alarm = find(id)?.takeIf { it.state == AlarmState.RINGING && it.snoozeMinutes > 0 } ?: return
        RingService.silence(id)
        put(alarm.copy(state = AlarmState.COUNTING_DOWN, nextMs = now() + alarm.snoozeMinutes * 60_000L))
    }

    fun pause(id: String): Boolean {
        val alarm = find(id)?.takeIf { it.state == AlarmState.COUNTING_DOWN } ?: return false
        put(alarm.copy(state = AlarmState.PAUSED, leftMs = maxOf(alarm.nextMs - now(), 1000)))
        return true
    }

    fun resume(id: String): Boolean {
        val alarm = find(id)?.takeIf { it.state == AlarmState.PAUSED } ?: return false
        put(alarm.copy(state = AlarmState.COUNTING_DOWN, nextMs = now() + alarm.leftMs))
        return true
    }

    /** Sets the alarms again: a restart clears them, and another clock moves them. */
    fun restore(isStart: Boolean) {
        for (alarm in all()) {
            when (alarm.state) {
                AlarmState.SCHEDULED -> {
                    val isOver = alarm.hour < 0 && alarm.nextMs <= now()
                    if (isOver) remove(alarm.id) else arm(alarm, alarm.nextRing(now()))
                }

                AlarmState.COUNTING_DOWN -> arm(alarm)

                // The phone went off while it rang.
                AlarmState.RINGING -> if (isStart) stop(alarm.id)

                AlarmState.PAUSED -> Unit
            }
            if (isStart) find(alarm.id)?.let(AlarmNotices::show)
        }
    }

    private fun arm(alarm: StoredAlarm, atMs: Long = alarm.nextMs) {
        if (atMs != alarm.nextMs) {
            synchronized(this) { write(read().put(alarm.id, alarm.copy(nextMs = atMs).json())) }
        }
        val screen = context.packageManager.getLaunchIntentForPackage(context.packageName)?.let {
            PendingIntent.getActivity(context, 0, it, PendingIntent.FLAG_IMMUTABLE)
        }
        try {
            manager.setAlarmClock(
                AlarmManager.AlarmClockInfo(atMs, screen),
                intent(AlarmReceiver.RING, alarm.id)
            )
        } catch (_: SecurityException) {
            // The user took the permission back. Its return sets the alarm again.
        }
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

    private fun read(): JSONObject = try {
        JSONObject(preferences.getString(KEY, null) ?: "{}")
    } catch (_: JSONException) {
        JSONObject()
    }

    private fun write(alarms: JSONObject) = preferences.edit().putString(KEY, alarms.toString()).apply()
}
