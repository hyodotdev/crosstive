package io.github.hyodotdev.crosstive.keepawake

import android.app.Activity
import android.app.Application
import android.os.Bundle
import android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
import io.github.hyodotdev.crosstive.Crosstive
import java.util.Collections
import java.util.WeakHashMap
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * The Kotlin implementation of the KeepAwake module: the keep-screen-on flag of
 * each activity's window. Its state is read and changed on the main thread only.
 */
class KeepAwakeModule : KeepAwakeSpec {
    /** In the order they were activated. */
    private val tags = LinkedHashSet<String>()

    /** Activities whose flag the module set. A flag the app set itself stays. */
    private val flagged: MutableSet<Activity> = Collections.newSetFromMap(WeakHashMap())

    init {
        // The flag belongs to one window, so each activity that comes to the screen gets it too.
        val application = Crosstive.applicationContext as Application
        application.registerActivityLifecycleCallbacks(
            object : Application.ActivityLifecycleCallbacks {
                override fun onActivityStarted(activity: Activity) = flagIfActive(activity)

                override fun onActivityResumed(activity: Activity) = flagIfActive(activity)

                override fun onActivityDestroyed(activity: Activity) {
                    flagged -= activity
                }

                override fun onActivityCreated(activity: Activity, state: Bundle?) = Unit

                override fun onActivityPaused(activity: Activity) = Unit

                override fun onActivityStopped(activity: Activity) = Unit

                override fun onActivitySaveInstanceState(activity: Activity, state: Bundle) = Unit
            }
        )
    }

    override suspend fun activate(tag: String): Unit = withContext(Dispatchers.Main) {
        tags += tag
        // Without an activity, as in the background, the next one that starts gets the flag.
        Crosstive.currentActivity?.let(::flagIfActive)
    }

    override suspend fun deactivate(tag: String): Unit = withContext(Dispatchers.Main) {
        if (tags.remove(tag) && tags.isEmpty()) unflagAll()
    }

    override suspend fun activeTags(): List<String> = withContext(Dispatchers.Main) { tags.toList() }

    override fun javaScriptStopped() {
        // Only the JavaScript that is gone could deactivate its tags.
        Crosstive.scope.launch(Dispatchers.Main) {
            tags.clear()
            unflagAll()
        }
    }

    private fun flagIfActive(activity: Activity) {
        val window = activity.window ?: return
        if (tags.isEmpty() || window.attributes.flags and FLAG_KEEP_SCREEN_ON != 0) return
        window.addFlags(FLAG_KEEP_SCREEN_ON)
        flagged += activity
    }

    private fun unflagAll() {
        for (activity in flagged) activity.window?.clearFlags(FLAG_KEEP_SCREEN_ON)
        flagged.clear()
    }
}
