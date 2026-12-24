package io.github.hyodotdev.crosstive.sharing

import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import androidx.core.content.IntentCompat

/**
 * Receives the report the share sheet sends when the user chooses a target,
 * or, since Android 15, the copy or edit action.
 */
class SharingChoiceReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val (token, listener) = waiting ?: return
        if (intent.getStringExtra(TOKEN) != token) return
        // Absent for the copy and edit actions, and for a target in another profile.
        val target =
            IntentCompat.getParcelableExtra(intent, Intent.EXTRA_CHOSEN_COMPONENT, ComponentName::class.java)
        listener(target?.flattenToString())
    }

    internal companion object {
        const val TOKEN = "io.github.hyodotdev.crosstive.sharing.TOKEN"

        /** The open sheet's token, and who waits for its report. Main thread only. */
        var waiting: Pair<String, (String?) -> Unit>? = null
    }
}
