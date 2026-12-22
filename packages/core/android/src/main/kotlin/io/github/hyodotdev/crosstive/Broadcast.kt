package io.github.hyodotdev.crosstive

import java.util.concurrent.CopyOnWriteArraySet
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow

/**
 * Sends the values of one event to everyone who collects [flow]. Each collector
 * gets every value sent after it started.
 */
class Broadcast<T> {
    private sealed interface Item<out T>

    private class Value<T>(val value: T) : Item<T>

    private class Mark(val reached: CompletableDeferred<Unit>) : Item<Nothing>

    private val listeners = CopyOnWriteArraySet<Channel<Item<T>>>()

    fun send(value: T) {
        for (listener in listeners) listener.trySend(Value(value))
    }

    /**
     * Returns once JavaScript has every value sent before. Call it at the end
     * of a member whose caller must not get an event after the result.
     */
    suspend fun delivered() {
        listeners.map { listener ->
            CompletableDeferred<Unit>().also { reached ->
                if (listener.trySend(Mark(reached)).isFailure) reached.complete(Unit)
            }
        }.awaitAll()
    }

    val flow: Flow<T> = flow {
        // A collector that leaves lets go of whoever waits for it.
        val items = Channel<Item<T>>(Channel.UNLIMITED) { (it as? Mark)?.reached?.complete(Unit) }
        listeners += items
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
}
