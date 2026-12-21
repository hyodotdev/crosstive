package io.github.hyodotdev.crosstive

import androidx.annotation.VisibleForTesting
import com.facebook.react.bridge.UiThreadUtil

/** Runs work on the main thread. Only a unit test, which has no main thread, replaces the two parts. */
internal object MainThread {
    @Volatile
    @set:VisibleForTesting
    var isCurrent: () -> Boolean = UiThreadUtil::isOnUiThread

    @Volatile
    @set:VisibleForTesting
    var post: (() -> Unit) -> Unit = { work -> UiThreadUtil.runOnUiThread(work) }

    /** Runs [work] now when called on the main thread, and after what is queued there otherwise. */
    fun run(work: () -> Unit) {
        if (isCurrent()) work() else post(work)
    }
}
