package io.github.hyodotdev.crosstive

import android.content.Context
import android.content.ContextWrapper
import android.view.View
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test

/**
 * The JVM's Android classes do nothing, so a container never holds a child:
 * these tests read which views the host made and what it showed in them.
 */
class ViewHostTest {
    @get:Rule
    val main = FakeMainThread()

    private val context: Context = ContextWrapper(null)
    private val made = mutableListOf<View>()
    private val shown = mutableListOf<Pair<View, String>>()
    private val host = ViewHost<View, String>(
        make = { _, _ -> View(context).also { made += it } },
        show = { view, props -> shown += view to props }
    )

    @Test
    fun aViewAppearsOnceItHasAContainerAndProps() {
        host.update(1, "first")
        assertEquals(0, made.size)
        host.attach(1, ViewContainer(context))
        host.update(1, "second")
        assertEquals(listOf(made[0] to "first", made[0] to "second"), shown)
        assertEquals(1, made.size)
    }

    @Test
    fun aResetForgetsPropsAndCommands() {
        var ran = 0
        host.update(1, "before")
        host.command(1) { ran++ }
        host.reset()
        host.attach(1, ViewContainer(context))
        assertEquals(0, made.size)
        host.update(1, "after")
        assertEquals(listOf(made.single() to "after"), shown)
        assertEquals(0, ran)
    }

    @Test
    fun aViewThatCanCloseIsClosedOnceWhenItsComponentIsGone() {
        var closed = 0

        class Closeable :
            View(context),
            AutoCloseable {
            override fun close() {
                closed++
            }
        }
        val host = ViewHost<View, String>(make = { _, _ -> Closeable() }, show = { _, _ -> })
        val container = ViewContainer(context)
        host.attach(1, container)
        host.update(1, "props")
        assertEquals(0, closed)
        host.detach(1, container)
        host.reset()
        assertEquals(1, closed)
    }

    @Test
    fun onlyAViewMadeForTheAppearanceIsMadeAgainWhenItChanges() {
        class Themed :
            View(context),
            MadeForAppearance
        val host = ViewHost<View, String>(
            make = { _, id -> (if (id == 1) Themed() else View(context)).also { made += it } },
            show = { view, props -> shown += view to props }
        )
        for (id in 1..2) {
            host.attach(id, ViewContainer(context))
            host.update(id, "props")
        }
        host.appearanceChanged(1)
        host.appearanceChanged(2)
        assertEquals(3, made.size)
        assertEquals(made[2] to "props", shown.last())
        // Without a container or a view there is nothing to make.
        host.appearanceChanged(3)
        assertEquals(3, made.size)
    }

    @Test
    fun aContainerFromBeforeAResetShowsNoViewOfTheNextJavaScript() {
        val stale = ViewContainer(context)
        val next = ViewContainer(context)
        host.attach(1, stale)
        host.update(1, "before")
        host.reset()
        host.update(1, "after")
        assertEquals(1, made.size)
        host.attach(1, next)
        assertEquals(listOf(made[0] to "before", made[1] to "after"), shown)
        // The stale container leaves late and takes nothing with it.
        host.detach(1, stale)
        host.update(1, "later")
        assertEquals(made[1] to "later", shown.last())
        assertEquals(2, made.size)
    }

    @Test
    fun aContainerCountsAsStaleFromTheMomentOfTheResetOnAnyThread() {
        val stale = ViewContainer(context)
        host.attach(1, stale)
        main.away { host.reset() }
        // The main thread has not forgotten the views yet.
        host.update(1, "after")
        assertEquals(0, made.size)
        main.drain()
        host.attach(1, ViewContainer(context))
        host.update(1, "next")
        assertEquals(listOf(made.single() to "next"), shown)
    }
}
