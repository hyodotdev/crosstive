package io.github.hyodotdev.crosstive.liveactivities

/** Lets the last call for a live activity win, whichever has its picture first. */
internal class LatestCall {
    private var last = 0
    private val done = mutableMapOf<String, Int>()

    @Synchronized
    fun next(): Int = ++last

    /** Whether a call after [call] did its work already. */
    @Synchronized
    fun isPassed(id: String, call: Int): Boolean = call < (done[id] ?: 0)

    /** Does [work] unless a later call did. Returns whether it did. */
    @Synchronized
    fun ifNewest(id: String, call: Int, work: () -> Unit): Boolean {
        if (isPassed(id, call)) return false
        work()
        done[id] = call
        return true
    }
}
