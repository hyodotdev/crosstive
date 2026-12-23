package io.github.hyodotdev.crosstive.alarms

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** A time that came, a button of a notification, and what clears or moves alarms. */
class AlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val id = AlarmBook.id(intent) ?: return AlarmBook.restore()
        when (intent.action) {
            RING -> AlarmBook.ring(id)
            STOP -> AlarmBook.stop(id)
            SNOOZE -> AlarmBook.snooze(id)
            PAUSE -> AlarmBook.pause(id)
            RESUME -> AlarmBook.resume(id)
            END -> AlarmBook.end(id)
        }
    }

    internal companion object {
        const val RING = "crosstive.alarms.RING"
        const val STOP = "crosstive.alarms.STOP"
        const val SNOOZE = "crosstive.alarms.SNOOZE"
        const val PAUSE = "crosstive.alarms.PAUSE"
        const val RESUME = "crosstive.alarms.RESUME"
        const val END = "crosstive.alarms.END"
    }
}
