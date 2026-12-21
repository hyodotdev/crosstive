package io.github.hyodotdev.crosstive

import org.junit.rules.ExternalResource

/** Stands in for the main thread: the test is on it while [current], and posted work waits for [drain]. */
class FakeMainThread : ExternalResource() {
    var current = true
    private val posted = ArrayDeque<() -> Unit>()
    private val real = MainThread.isCurrent to MainThread.post

    /** Runs [work] as a thread other than the main one. */
    fun <T> away(work: () -> T): T {
        current = false
        try {
            return work()
        } finally {
            current = true
        }
    }

    fun drain() {
        while (true) (posted.removeFirstOrNull() ?: return)()
    }

    override fun before() {
        MainThread.isCurrent = { current }
        MainThread.post = { work -> posted += work }
    }

    override fun after() {
        MainThread.isCurrent = real.first
        MainThread.post = real.second
    }
}
