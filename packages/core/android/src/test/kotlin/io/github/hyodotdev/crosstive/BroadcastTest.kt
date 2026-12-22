package io.github.hyodotdev.crosstive

import java.util.concurrent.CopyOnWriteArrayList
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class BroadcastTest {
    @Test
    fun deliveredWaitsForEveryValueSentBefore() = runBlocking(Dispatchers.Default) {
        repeat(200) {
            val events = Broadcast<Int>()
            val logs = List(2) { CopyOnWriteArrayList<Int>() }
            val jobs = logs.map { log ->
                launch(start = CoroutineStart.UNDISPATCHED) { events.flow.collect { log += it } }
            }
            for (value in 0 until 20) events.send(value)
            withTimeout(5_000) { events.delivered() }
            for (log in logs) assertEquals((0 until 20).toList(), log.toList())
            for (job in jobs) job.cancelAndJoin()
        }
    }

    @Test
    fun oneThatWaitsKeepsTheNewestForTheFirstCollector() = runBlocking {
        val events = Broadcast<Int>(waits = true)
        for (value in 0 until 70) events.send(value)
        val kept = async(start = CoroutineStart.UNDISPATCHED) { events.delivered() }
        assertFalse(kept.isCompleted)
        val logs = List(2) { CopyOnWriteArrayList<Int>() }
        val jobs = logs.map { log ->
            launch(start = CoroutineStart.UNDISPATCHED) { events.flow.collect { log += it } }
        }
        events.send(70)
        withTimeout(5_000) {
            kept.await()
            events.delivered()
        }
        assertEquals((6..70).toList(), logs[0].toList())
        assertEquals(listOf(70), logs[1].toList())
        for (job in jobs) job.cancelAndJoin()
    }

    @Test
    fun deliveredReturnsWithoutACollector() = runBlocking {
        withTimeout(5_000) { Broadcast<Int>().delivered() }
    }

    @Test
    fun deliveredReturnsWhenTheCollectorLeaves() = runBlocking(Dispatchers.Default) {
        repeat(200) {
            val events = Broadcast<Int>()
            val job = launch(start = CoroutineStart.UNDISPATCHED) { events.flow.collect {} }
            for (value in 0 until 20) events.send(value)
            val delivered = async { events.delivered() }
            job.cancelAndJoin()
            withTimeout(5_000) { delivered.await() }
        }
    }
}
