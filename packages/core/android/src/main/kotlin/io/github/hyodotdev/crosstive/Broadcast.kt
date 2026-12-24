package io.github.hyodotdev.crosstive

import java.util.concurrent.CopyOnWriteArraySet
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow

/**
 * Sends the values of one event to everyone who collects [flow]. Each collector
 * gets every value sent after it started. One that [waits] keeps the newest
 * values while nobody collects, such as the tap that started the app, for the
 * first collector.
 */
class Broadcast<T>(private val waits: Boolean = false) {
    private sealed interface Item<out T>

    private class Value<T>(val value: T) : Item<T>

    private class Mark(val reached: CompletableDeferred<Unit>) : Item<Nothing>

    private val listeners = CopyOnWriteArraySet<Channel<Item<T>>>()

    /** What came while nobody collected, for the first collector. */
    private val waiting = ArrayDeque<Item<T>>()

    fun send(value: T) = synchronized(waiting) {
        if (waits && listeners.isEmpty()) {
            waiting.addLast(Value(value))
            if (waiting.size > WAITING_LIMIT) (waiting.removeFirst() as? Mark)?.reached?.complete(Unit)
        }
        for (listener in listeners) listener.trySend(Value(value))
    }

    /** Forgets the values that wait for a collector and are over. */
    fun forget(isOver: (T) -> Boolean) = synchronized(waiting) {
        waiting.removeAll { it is Value && isOver(it.value) }
        Unit
    }

    /**
     * Returns once JavaScript has every value sent before. Call it at the end
     * of a member whose caller must not get an event after the result. One
     * that waits returns after the first collector took what it kept.
     */
    suspend fun delivered() {
        val marks = synchronized(waiting) {
            val kept = if (waiting.isEmpty()) emptyList() else listOf(Mark(CompletableDeferred()))
            waiting += kept
            kept.map { it.reached } + listeners.map { listener ->
                CompletableDeferred<Unit>().also { reached ->
                    if (listener.trySend(Mark(reached)).isFailure) reached.complete(Unit)
                }
            }
        }
        marks.awaitAll()
    }

    val flow: Flow<T> = flow {
        // A collector that leaves lets go of whoever waits for it.
        val items = Channel<Item<T>>(Channel.UNLIMITED) { (it as? Mark)?.reached?.complete(Unit) }
        synchronized(waiting) {
            waiting.forEach(items::trySend)
            waiting.clear()
            listeners += items
        }
        try {
            for (item in items) {
                when (item) {
                    is Value -> emit(item.value)
                    is Mark -> item.reached.complete(Unit)
                }
            }
        } finally {
            listeners -= items
            items.cancel()
        }
    }

    private companion object {
        const val WAITING_LIMIT = 64
    }
}
