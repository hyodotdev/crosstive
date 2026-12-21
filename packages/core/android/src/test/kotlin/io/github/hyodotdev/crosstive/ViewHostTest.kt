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
    fun aContainerMountedBeforeAResetShowsTheNextProps() {
        host.attach(1, ViewContainer(context))
        host.reset()
        host.update(1, "after")
        assertEquals(listOf(made.single() to "after"), shown)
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
    fun aViewIsMadeAgainForTheContainerThatReplacesAStaleOne() {
        val stale = ViewContainer(context)
        val next = ViewContainer(context)
        host.attach(1, stale)
        host.reset()
        host.update(1, "after")
        host.attach(1, next)
        assertEquals(listOf(made[0] to "after", made[1] to "after"), shown)
        // The stale container leaves late and takes nothing with it.
        host.detach(1, stale)
        host.update(1, "later")
        assertEquals(made[1] to "later", shown.last())
        assertEquals(2, made.size)
    }
}
