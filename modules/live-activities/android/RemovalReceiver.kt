package io.github.hyodotdev.crosstive.liveactivities

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** Hears that the user swiped a live activity away. */
class RemovalReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        intent.data?.schemeSpecificPart?.let { LiveUpdates.removals.send(RemovedLiveActivity(it)) }
    }
}
