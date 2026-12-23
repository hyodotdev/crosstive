package io.github.hyodotdev.crosstive.appicon

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Brings the usual icon back after an update that came without the chosen one. Android keeps the
 * usual entry off until then, and the user could not open the app.
 */
class UpdateReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_MY_PACKAGE_REPLACED) return
        val entries = LauncherEntries(context)
        if (entries.current() == null) entries.find(null)?.let(entries::turnOn)
    }
}
