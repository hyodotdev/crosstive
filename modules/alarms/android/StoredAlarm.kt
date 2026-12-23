package io.github.hyodotdev.crosstive.alarms

import java.util.Calendar
import org.json.JSONObject

/** An alarm as it is kept, so it still rings after a restart of the phone. */
internal data class StoredAlarm(
    val id: String,
    val title: String,
    val state: AlarmState,
    /** When it rings next. */
    val nextMs: Long,
    /** When one that counts down rings, since the phone started, and which start of the phone that was. */
    val endMs: Long = 0,
    val boot: Int = 0,
    /** What a paused one still has to run. */
    val leftMs: Long = 0,
    val snoozeMinutes: Int = 0,
    /** Name of its sound in the app's files, or nothing for the system's. */
    val sound: String = "",
    val color: String = "",
    val stopLabel: String = "",
    val snoozeLabel: String = "",
    val pauseLabel: String = "",
    val resumeLabel: String = "",
    val pausedLabel: String = "",
    /** The time of the day, or -1 for one that rings at a moment. */
    val hour: Int = -1,
    val minute: Int = 0,
    /** The days it rings on, as `Calendar` counts them. */
    val weekdays: List<Int> = emptyList()
) {
    /** The next moment after [nowMs] that has the time and the day of this alarm. */
    fun nextRing(nowMs: Long): Long {
        if (hour < 0) return nextMs
        val time = Calendar.getInstance()
        time.timeInMillis = nowMs
        time.set(Calendar.HOUR_OF_DAY, hour)
        time.set(Calendar.MINUTE, minute)
        time.set(Calendar.SECOND, 0)
        time.set(Calendar.MILLISECOND, 0)
        while (time.timeInMillis <= nowMs ||
            (weekdays.isNotEmpty() && time.get(Calendar.DAY_OF_WEEK) !in weekdays)
        ) {
            time.add(Calendar.DAY_OF_MONTH, 1)
        }
        return time.timeInMillis
    }

    fun json(): JSONObject = JSONObject()
        .put("title", title)
        .put("state", state.name)
        .put("nextMs", nextMs)
        .put("endMs", endMs)
        .put("boot", boot)
        .put("leftMs", leftMs)
        .put("snoozeMinutes", snoozeMinutes)
        .put("sound", sound)
        .put("color", color)
        .put("stop", stopLabel)
        .put("snooze", snoozeLabel)
        .put("pause", pauseLabel)
        .put("resume", resumeLabel)
        .put("paused", pausedLabel)
        .put("hour", hour)
        .put("minute", minute)
        .put("weekdays", weekdays.joinToString(","))

    companion object {
        fun of(id: String, json: JSONObject) = StoredAlarm(
            id = id,
            title = json.getString("title"),
            state = AlarmState.valueOf(json.getString("state")),
            nextMs = json.getLong("nextMs"),
            endMs = json.optLong("endMs"),
            boot = json.optInt("boot"),
            leftMs = json.getLong("leftMs"),
            snoozeMinutes = json.getInt("snoozeMinutes"),
            sound = json.getString("sound"),
            color = json.getString("color"),
            stopLabel = json.getString("stop"),
            snoozeLabel = json.getString("snooze"),
            pauseLabel = json.getString("pause"),
            resumeLabel = json.getString("resume"),
            pausedLabel = json.getString("paused"),
            hour = json.getInt("hour"),
            minute = json.getInt("minute"),
            weekdays = json.getString("weekdays").split(",").mapNotNull { it.toIntOrNull() }
        )
    }
}
