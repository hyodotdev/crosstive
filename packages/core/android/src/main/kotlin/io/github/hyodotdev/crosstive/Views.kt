package io.github.hyodotdev.crosstive

import android.content.Context
import android.content.res.Configuration
import android.graphics.Canvas
import android.view.View
import android.widget.FrameLayout
import androidx.core.content.OnConfigurationChangedProvider
import androidx.core.util.Consumer
import com.facebook.react.bridge.Dynamic
import com.facebook.react.bridge.ReactContext
import com.facebook.react.uimanager.BackgroundStyleApplicator
import com.facebook.react.uimanager.LengthPercentage
import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.ViewProps
import com.facebook.react.uimanager.annotations.ReactProp
import com.facebook.react.uimanager.annotations.ReactPropGroup
import com.facebook.react.uimanager.style.BorderRadiusProp
import java.util.concurrent.atomic.AtomicInteger

/**
 * A view that takes its light or dark colors when it is made. Its host makes it again when the
 * app's appearance changes. Other views draw themselves again in `onConfigurationChanged`.
 */
interface MadeForAppearance

/**
 * The views of one type that are on screen, by the id their React component
 * chose. A view exists while it has both a container and props, whichever
 * came first. Generated bridges own one host per view.
 */
class ViewHost<V : View, P : Any>(private val make: (Context, Int) -> V, private val show: (V, P) -> Unit) {
    private inner class Entry {
        var container: ViewContainer? = null

        /** What [runtimes] was when the container came: it is on a screen of that JavaScript. */
        var runtime = 0
        var props: P? = null
        var view: V? = null

        /** Commands that arrived before the view existed. */
        val pending = mutableListOf<(V) -> Unit>()

        fun remove() {
            view?.let { container?.removeView(it) }
            (view as? AutoCloseable)?.close()
            view = null
        }
    }

    // Read and written on the main thread only.
    private val entries = HashMap<Int, Entry>()

    /** How many JavaScript runtimes went away. */
    private val runtimes = AtomicInteger()

    /** [container] is on screen for the view [id]. Main thread only. */
    internal fun attach(id: Int, container: ViewContainer) {
        val entry = entries.getOrPut(id) { Entry() }
        if (entry.container !== container) {
            // A reload can leave the view in the container of the screen before it.
            entry.remove()
            entry.container = container
        }
        entry.runtime = runtimes.get()
        appear(id)
    }

    /** [container] no longer shows the view [id]. Main thread only. */
    internal fun detach(id: Int, container: ViewContainer) {
        val entry = entries[id]?.takeIf { it.container === container } ?: return
        entry.remove()
        entry.container = null
        if (entry.props == null) entries.remove(id)
    }

    /** The view [id] is in an app that turned light or dark. Main thread only. */
    internal fun appearanceChanged(id: Int) {
        val entry = entries[id]?.takeIf { it.view is MadeForAppearance } ?: return
        entry.remove()
        appear(id)
    }

    /** Shows [props] in the view [id], which appears now if its container is here. */
    fun update(id: Int, props: P) = MainThread.run {
        val entry = entries.getOrPut(id) { Entry() }
        entry.props = props
        entry.view?.let { show(it, props) } ?: appear(id)
    }

    /** The component of the view [id] is gone. */
    fun drop(id: Int) = MainThread.run { forget(id) }

    /** Runs [run] on the view [id], once it exists. */
    fun command(id: Int, run: (V) -> Unit) = MainThread.run {
        val entry = entries[id] ?: return@run
        entry.view?.let(run) ?: entry.pending.add(run)
    }

    /**
     * The JavaScript that chose the ids is gone, so every component is. A
     * container that is still here is on a screen of that JavaScript, and
     * shows no view of the next one, which reuses the ids.
     */
    fun reset() {
        // Counted on this thread: a container the next JavaScript mounts comes after.
        runtimes.incrementAndGet()
        MainThread.run { entries.keys.toList().forEach(::forget) }
    }

    /** Removes the view [id] and its props. Its container stays until it detaches. */
    private fun forget(id: Int) {
        val entry = entries[id] ?: return
        entry.remove()
        entry.props = null
        entry.pending.clear()
        if (entry.container == null) entries.remove(id)
    }

    /** Creates the view [id] once it has a container of this JavaScript and props. */
    private fun appear(id: Int) {
        val entry = entries[id] ?: return
        val container = entry.container?.takeIf { entry.runtime == runtimes.get() } ?: return
        val props = entry.props ?: return
        if (entry.view != null) return
        val view = make(container.madeWith, id)
        entry.view = view
        container.addView(
            view,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        show(view, props)
        val pending = entry.pending.toList()
        entry.pending.clear()
        pending.forEach { it(view) }
    }
}

/**
 * What React Native mounts for a view: it sizes this, and the view fills it.
 * React Native lays out only its own views, so this lays out its child.
 */
class ViewContainer(context: Context) : FrameLayout(context) {
    /** Its context. A unit test reads it here: on the JVM `getContext()` returns null. */
    internal val madeWith = context

    internal var viewType: String? = null
    internal var viewId = 0

    // The host this is attached to, and under which id.
    private var host: ViewHost<*, *>? = null
    private var attachedId = 0

    /** Whether the style's `overflow` clips the view, to the corners of `borderRadius`. */
    internal var clips = false
        set(value) {
            field = value
            invalidate()
        }

    /** Whether the app was dark when the view was made or last told; `null` before there can be one. */
    private var wasDark: Boolean? = null
    private var activity: OnConfigurationChangedProvider? = null

    // Later, since AppCompat first shows its listeners the system's appearance, not the app's own.
    private val activityChanged = Consumer<Configuration> {
        post {
            if (isAttachedToWindow &&
                followAppearance()
            ) {
                dispatchConfigurationChanged(resources.configuration)
            }
        }
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        // An app that turns dark by itself changes its activity, which tells no view.
        activity = (madeWith as? ReactContext)?.currentActivity as? OnConfigurationChangedProvider
        activity?.addOnConfigurationChangedListener(activityChanged)
        // It may have changed while another screen was in front.
        if (followAppearance()) dispatchConfigurationChanged(resources.configuration)
    }

    override fun onDetachedFromWindow() {
        super.onDetachedFromWindow()
        activity?.removeOnConfigurationChangedListener(activityChanged)
        activity = null
    }

    override fun onConfigurationChanged(configuration: Configuration) {
        super.onConfigurationChanged(configuration)
        followAppearance()
    }

    /** Has a view that needs it made again after the app turned light or dark, and returns whether it did. */
    private fun followAppearance(): Boolean {
        val isDark = isDark()
        if (isDark == wasDark) return false
        wasDark = isDark
        host?.appearanceChanged(attachedId)
        return true
    }

    private fun isDark(): Boolean {
        val night = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
        return night == Configuration.UI_MODE_NIGHT_YES
    }

    override fun dispatchDraw(canvas: Canvas) {
        if (clips) BackgroundStyleApplicator.clipToPaddingBox(this, canvas)
        super.dispatchDraw(canvas)
    }

    override fun requestLayout() {
        super.requestLayout()
        // Nothing above answers a layout request, so the child gets this size.
        post {
            measure(
                MeasureSpec.makeMeasureSpec(width, MeasureSpec.EXACTLY),
                MeasureSpec.makeMeasureSpec(height, MeasureSpec.EXACTLY)
            )
            layout(left, top, right, bottom)
        }
    }

    /** Tells the host of this container's type that the view [viewId] is here. */
    internal fun attach(hosts: Map<String, ViewHost<*, *>>) {
        val next = hosts[viewType].takeIf { viewId != 0 }
        if (next === host && viewId == attachedId) return
        detach()
        host = next
        attachedId = viewId
        // The view can be made long before its screen is on a window.
        if (wasDark == null) wasDark = isDark()
        next?.attach(viewId, this)
    }

    internal fun detach() {
        host?.detach(attachedId, this)
        host = null
        attachedId = 0
    }
}

/**
 * The view manager of the container a module's views are mounted in. A
 * generated package registers one under the module's component name.
 */
class ContainerViewManager(private val name: String, private val hosts: Map<String, ViewHost<*, *>>) :
    SimpleViewManager<ViewContainer>() {
    override fun getName() = name

    @ReactProp(name = "viewType")
    fun setViewType(view: ViewContainer, value: String?) {
        view.viewType = value
    }

    @ReactProp(name = "viewId")
    fun setViewId(view: ViewContainer, value: Int) {
        view.viewId = value
    }

    // In the order of `BorderRadiusProp`, as React Native's own view manager lists them.
    @ReactPropGroup(
        names = [
            ViewProps.BORDER_RADIUS,
            ViewProps.BORDER_TOP_LEFT_RADIUS,
            ViewProps.BORDER_TOP_RIGHT_RADIUS,
            ViewProps.BORDER_BOTTOM_RIGHT_RADIUS,
            ViewProps.BORDER_BOTTOM_LEFT_RADIUS,
            ViewProps.BORDER_TOP_START_RADIUS,
            ViewProps.BORDER_TOP_END_RADIUS,
            ViewProps.BORDER_BOTTOM_START_RADIUS,
            ViewProps.BORDER_BOTTOM_END_RADIUS,
            ViewProps.BORDER_END_END_RADIUS,
            ViewProps.BORDER_END_START_RADIUS,
            ViewProps.BORDER_START_END_RADIUS,
            ViewProps.BORDER_START_START_RADIUS
        ]
    )
    fun setBorderRadius(view: ViewContainer, index: Int, radius: Dynamic) {
        val corner = BorderRadiusProp.entries[index]
        BackgroundStyleApplicator.setBorderRadius(view, corner, LengthPercentage.setFromDynamic(radius))
        view.invalidate()
    }

    @ReactProp(name = ViewProps.OVERFLOW)
    fun setOverflow(view: ViewContainer, overflow: String?) {
        view.clips = overflow == "hidden" || overflow == "scroll"
    }

    override fun createViewInstance(context: ThemedReactContext) = ViewContainer(context)

    override fun onAfterUpdateTransaction(view: ViewContainer) {
        super.onAfterUpdateTransaction(view)
        view.attach(hosts)
    }

    override fun onDropViewInstance(view: ViewContainer) {
        super.onDropViewInstance(view)
        view.detach()
    }
}
