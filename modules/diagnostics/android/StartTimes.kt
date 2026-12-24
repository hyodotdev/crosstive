package io.github.hyodotdev.crosstive.diagnostics

import android.app.Activity
import android.app.ActivityManager
import android.app.ActivityManager.RunningAppProcessInfo
import android.app.Application
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.os.SystemClock
import android.view.ViewGroup
import android.view.ViewTreeObserver
import io.github.hyodotdev.crosstive.Crosstive

/** When the parts of this start happened, on the clock that also counts sleep. */
internal class StartTimes : Application.ActivityLifecycleCallbacks {
    private val app = Crosstive.applicationContext as Application

    /** When the user opened the app; missing when no screen was asked for. */
    private val opened: Long? = processStart.takeIf {
        val process = RunningAppProcessInfo()
        ActivityManager.getMyMemoryState(process)
        process.importance == RunningAppProcessInfo.IMPORTANCE_FOREGROUND
    }

    @Volatile private var firstScreen: Long? = null

    @Volatile private var ready: Long? = null

    init {
        app.registerActivityLifecycleCallbacks(this)
    }

    val value: Startup get() = Startup(since(firstScreen), since(ready))

    fun markReady() {
        synchronized(this) {
            if (ready != null) return
            ready = SystemClock.elapsedRealtime()
        }
        Handler(Looper.getMainLooper()).post { Crosstive.currentActivity?.reportFullyDrawn() }
    }

    private fun since(time: Long?): Double? =
        if (opened == null || time == null) null else (time - opened).toDouble()

    override fun onActivityCreated(activity: Activity, state: Bundle?) {
        val observer = activity.window.decorView.viewTreeObserver
        observer.addOnPreDrawListener(
            object : ViewTreeObserver.OnPreDrawListener {
                override fun onPreDraw(): Boolean {
                    // Its root holds the first screen once React Native drew it.
                    val root = activity.findViewById<ViewGroup>(android.R.id.content)?.getChildAt(0)
                    if (root is ViewGroup && root.childCount > 0) {
                        firstScreen = firstScreen ?: SystemClock.elapsedRealtime()
                        activity.window.decorView.viewTreeObserver.removeOnPreDrawListener(this)
                        app.unregisterActivityLifecycleCallbacks(this@StartTimes)
                    }
                    return true
                }
            }
        )
    }

    override fun onActivityStarted(activity: Activity) = Unit

    override fun onActivityResumed(activity: Activity) = Unit

    override fun onActivityPaused(activity: Activity) = Unit

    override fun onActivityStopped(activity: Activity) = Unit

    override fun onActivitySaveInstanceState(activity: Activity, state: Bundle) = Unit

    override fun onActivityDestroyed(activity: Activity) = Unit

    private companion object {
        val processStart: Long
            get() = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                Process.getStartRequestedElapsedRealtime()
            } else {
                Process.getStartElapsedRealtime()
            }
    }
}
