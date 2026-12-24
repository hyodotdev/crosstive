package io.github.hyodotdev.crosstive.notifications

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import io.github.hyodotdev.crosstive.Crosstive
import kotlinx.coroutines.launch

/** Shows a scheduled notification when its alarm fires, and sets the alarms again after a reboot. */
class NotificationReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val app = context.applicationContext
        val pending = goAsync()
        Crosstive.scope.launch {
            try {
                when (intent.action) {
                    Notifier.ACTION_FIRE -> Notifier.scheduledId(intent)?.let { Notifier.fire(app, it) }
                    Intent.ACTION_BOOT_COMPLETED, Intent.ACTION_MY_PACKAGE_REPLACED -> Notifier.restore(app)
                }
            } finally {
                pending.finish()
            }
        }
    }
}
