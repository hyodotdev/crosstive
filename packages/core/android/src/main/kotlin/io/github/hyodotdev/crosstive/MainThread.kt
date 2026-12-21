package io.github.hyodotdev.crosstive

import com.facebook.react.bridge.UiThreadUtil

/** Runs work on the main thread. A unit test, which has no main thread, replaces both parts. */
internal object MainThread {
    @Volatile
    var isCurrent: () -> Boolean = UiThreadUtil::isOnUiThread

    @Volatile
    var post: (() -> Unit) -> Unit = { work -> UiThreadUtil.runOnUiThread(work) }

    /** Runs [work] now when called on the main thread, and after what is queued there otherwise. */
    fun run(work: () -> Unit) {
        if (isCurrent()) work() else post(work)
    }
}
