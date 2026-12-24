package io.github.hyodotdev.crosstive

import android.content.Intent
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test

class IntentsTest {
    @get:Rule
    val main = FakeMainThread()

    /** What a listener received, without the intents other tests left in [Crosstive]. */
    private class Received(private val mine: Set<Intent>) : (Intent) -> Unit {
        val intents = mutableListOf<Intent>()

        override fun invoke(intent: Intent) {
            if (intent in mine) intents += intent
        }
    }

    @Test
    fun aListenerOnTheMainThreadReceivesEarlierIntentsAtOnce() {
        val (earlier, later) = Intent() to Intent()
        val received = Received(setOf(earlier, later))
        Crosstive.onNewIntent(earlier)
        val stop = Crosstive.onIntent(received)
        assertEquals(listOf(earlier), received.intents)
        Crosstive.onNewIntent(later)
        assertEquals(listOf(earlier, later), received.intents)
        stop()
        Crosstive.onNewIntent(later)
        assertEquals(listOf(earlier, later), received.intents)
    }

    @Test
    fun aListenerFromAnotherThreadReceivesIntentsOnTheMainThreadInOrder() {
        val (earlier, later) = Intent() to Intent()
        val received = Received(setOf(earlier, later))
        Crosstive.onNewIntent(earlier)
        val stop = main.away { Crosstive.onIntent(received) }
        // Arrives on the main thread before the listener subscribed there.
        Crosstive.onNewIntent(later)
        assertEquals(emptyList<Intent>(), received.intents)
        main.drain()
        assertEquals(listOf(earlier, later), received.intents)
        stop()
    }

    @Test
    fun anIntentWithAnExtraOnlyItsSenderKnowsArrives() {
        val foreign = object : Intent() {
            override fun hasExtra(name: String): Boolean = throw RuntimeException("unmarshalling")
        }
        val received = Received(setOf(foreign))
        val stop = Crosstive.onIntent(received)
        Crosstive.onNewIntent(foreign)
        assertEquals(listOf<Intent>(foreign), received.intents)
        stop()
    }

    @Test
    fun aListenerStoppedBeforeItSubscribedReceivesNothing() {
        val earlier = Intent()
        val received = Received(setOf(earlier))
        Crosstive.onNewIntent(earlier)
        val stop = main.away { Crosstive.onIntent(received) }
        stop()
        main.drain()
        Crosstive.onNewIntent(earlier)
        assertEquals(emptyList<Intent>(), received.intents)
    }

    @Test
    fun aListenerThatStopsItselfReceivesNoMoreEarlierIntents() {
        val (first, second) = Intent() to Intent()
        val received = mutableListOf<Intent>()
        Crosstive.onNewIntent(first)
        Crosstive.onNewIntent(second)
        var stop = {}
        main.away {
            stop = Crosstive.onIntent { intent ->
                if (intent === first || intent === second) {
                    received += intent
                    stop()
                }
            }
        }
        main.drain()
        Crosstive.onNewIntent(second)
        assertEquals(listOf(first), received)
    }

    @Test
    fun aListenerStoppedFromAnotherThreadReceivesNothingAfterThat() {
        val later = Intent()
        val received = Received(setOf(later))
        val stop = Crosstive.onIntent(received)
        main.away { stop() }
        // Arrives before the main thread took the listener off its list.
        Crosstive.onNewIntent(later)
        assertEquals(emptyList<Intent>(), received.intents)
        main.drain()
    }

    @Test
    fun aListenerStoppedByAnEarlierOneDoesNotReceiveThatIntent() {
        val intent = Intent()
        val received = Received(setOf(intent))
        var stopSecond = {}
        val stopFirst = Crosstive.onIntent { if (it === intent) stopSecond() }
        stopSecond = Crosstive.onIntent(received)
        Crosstive.onNewIntent(intent)
        assertEquals(emptyList<Intent>(), received.intents)
        stopFirst()
    }
}
