package io.github.hyodotdev.crosstive.updates

import android.app.Activity
import android.app.Application
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.ViewGroup
import android.view.ViewTreeObserver
import io.github.hyodotdev.crosstive.Crosstive

/**
 * Chooses the bundle at each start and watches whether its first screen comes and
 * stays. [onFront] runs when the app comes to the front, for the first time or an
 * hour after the last call.
 */
internal class StartWatcher(private val store: UpdateStore, private val onFront: () -> Unit) :
    Application.ActivityLifecycleCallbacks {
    private val main = Handler(Looper.getMainLooper())

    /** Activities that exist, and those on the screen. */
    @Volatile private var alive = 0
    private var visible = 0
    private var lastFront: Long? = null

    @Volatile private var started = 0L

    private var hasDrawn = false
    private val pass = Runnable { store.endTrial(passed = true) }
    private val front = Runnable {
        val now = SystemClock.elapsedRealtime()
        val isDue = lastFront.let { it == null || now - it >= BETWEEN_CHECKS }
        if (visible > 0 && store.canRun && isDue) {
            lastFront = now
            onFront()
        }
    }

    init {
        (Crosstive.applicationContext as Application).registerActivityLifecycleCallbacks(this)
    }

    /** Runs on a thread of React Native. */
    fun choose(): String? {
        started = SystemClock.elapsedRealtime()
        main.removeCallbacks(pass)
        // After the old screen is gone, which React Native asked the main thread for before this.
        main.post { hasDrawn = false }
        // On a slow phone the first screen came long before this.
        checkSoon()
        // Work in the background runs JavaScript without an activity.
        return store.choose(isVisible = alive > 0)
    }

    private fun checkSoon() {
        main.removeCallbacks(front)
        main.postDelayed(front, START)
    }

    private fun didDraw() {
        hasDrawn = true
        main.removeCallbacks(pass)
        main.postDelayed(pass, UpdateStore.TRIAL)
    }

    override fun onActivityCreated(activity: Activity, state: Bundle?) {
        alive++
        // Its root holds the first screen once React Native drew it. Watched before every frame,
        // since JavaScript may start again.
        activity.window.decorView.viewTreeObserver.addOnPreDrawListener(
            ViewTreeObserver.OnPreDrawListener {
                if (!hasDrawn && store.canRun) {
                    val root = activity.findViewById<ViewGroup>(android.R.id.content)?.getChildAt(0)
                    if (root is ViewGroup && root.childCount > 0) didDraw()
                }
                true
            }
        )
    }

    override fun onActivityStarted(activity: Activity) {
        visible++
    }

    override fun onActivityResumed(activity: Activity) = checkSoon()

    override fun onActivityStopped(activity: Activity) {
        visible--
        if (visible > 0 || activity.isChangingConfigurations) return
        // Nothing showed for so long that the update, not the user, ended this start.
        if (!hasDrawn && SystemClock.elapsedRealtime() - started >= UpdateStore.TRIAL) return
        main.removeCallbacks(pass)
        store.endTrial(passed = false)
    }

    override fun onActivityDestroyed(activity: Activity) {
        alive--
    }

    override fun onActivityPaused(activity: Activity) = Unit

    override fun onActivitySaveInstanceState(activity: Activity, state: Bundle) = Unit

    private companion object {
        const val BETWEEN_CHECKS = 60 * 60 * 1000L
        const val START = 1000L
    }
}
