package io.github.hyodotdev.crosstive

import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.delay
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class CallOrderTest {
    @Test
    fun membersStartInCallOrder() {
        repeat(10) {
            val calls = CallOrder()
            val entered = mutableListOf<Int>()
            val finished = CountDownLatch(500)
            for (value in 0 until 500) {
                calls.start {
                    synchronized(entered) { entered += value }
                    delay(1)
                    finished.countDown()
                }
            }
            assertTrue(finished.await(10, TimeUnit.SECONDS))
            assertEquals((0 until 500).toList(), entered)
        }
    }
}
