package io.github.hyodotdev.crosstive.notifications

import io.github.hyodotdev.crosstive.Stops

/** Lets the last call for a notification win, whichever has its picture first. */
internal class LatestCall {
    private val done = mutableMapOf<String, Long>()
    private val cancelled = Stops()

    /** Does [work] for the notification [id], unless a later call did. */
    @Synchronized
    fun ifNewest(id: String, call: Long, work: () -> Unit) {
        if (call < (done[id] ?: 0) || cancelled.cameAfter(call)) return
        work()
        done[id] = call
    }

    /** Does [work], which removes every notification. */
    @Synchronized
    fun cancelAll(call: Long, work: () -> Unit) {
        cancelled.add(call)
        work()
    }
}
