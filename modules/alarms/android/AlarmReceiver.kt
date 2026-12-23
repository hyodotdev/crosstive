package io.github.hyodotdev.crosstive.alarms

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** A time that came, a button of a notification, and what clears or moves alarms. */
class AlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val action = intent.action
        val id = AlarmBook.id(intent)
        if (id == null) {
            val isStart = action == Intent.ACTION_BOOT_COMPLETED ||
                action == Intent.ACTION_MY_PACKAGE_REPLACED
            return AlarmBook.restore(isStart)
        }
        when (action) {
            RING -> AlarmBook.ring(id)
            STOP -> AlarmBook.stop(id)
            SNOOZE -> AlarmBook.snooze(id)
            PAUSE -> AlarmBook.pause(id)
            RESUME -> AlarmBook.resume(id)
            REMOVE -> AlarmBook.remove(id)
        }
    }

    internal companion object {
        const val RING = "crosstive.alarms.RING"
        const val STOP = "crosstive.alarms.STOP"
        const val SNOOZE = "crosstive.alarms.SNOOZE"
        const val PAUSE = "crosstive.alarms.PAUSE"
        const val RESUME = "crosstive.alarms.RESUME"
        const val REMOVE = "crosstive.alarms.REMOVE"
    }
}
