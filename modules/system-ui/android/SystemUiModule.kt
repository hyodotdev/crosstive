package io.github.hyodotdev.crosstive.systemui

import android.app.Activity
import android.app.Application
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.ViewTreeObserver
import android.view.WindowInsetsController
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import com.facebook.react.modules.core.DefaultHardwareBackBtnHandler
import io.github.hyodotdev.crosstive.Crosstive
import java.lang.ref.WeakReference

/** The Kotlin implementation of the SystemUi module. */
class SystemUiModule : SystemUiSpec {
    private val main = Handler(Looper.getMainLooper())

    /** The view whose frames wait. The system keeps its start screen until the first one. */
    private var held: View? = null
    private val hold = ViewTreeObserver.OnPreDrawListener { false }

    private enum class Wish { BACKGROUND, LAUNCH_SCREEN, BAR_HIDDEN, BAR_STYLE }

    /** What the app asked for, which an activity that Android makes anew gets again. Main thread only. */
    private val wishes = mutableMapOf<Wish, Activity.() -> Unit>()

    /** The activity that has what the app asked for. */
    private var done: WeakReference<Activity>? = null

    init {
        val application = Crosstive.applicationContext as Application
        application.registerActivityLifecycleCallbacks(object : Application.ActivityLifecycleCallbacks {
            override fun onActivityResumed(activity: Activity) {
                if (activity === done?.get() || !isOwn(activity)) return
                done = WeakReference(activity)
                wishes.values.forEach { activity.it() }
                wishes.remove(Wish.LAUNCH_SCREEN)
            }

            override fun onActivityCreated(activity: Activity, state: Bundle?) = Unit

            override fun onActivityStarted(activity: Activity) = Unit

            override fun onActivityPaused(activity: Activity) = Unit

            override fun onActivityStopped(activity: Activity) = Unit

            override fun onActivitySaveInstanceState(activity: Activity, state: Bundle) = Unit

            override fun onActivityDestroyed(activity: Activity) = Unit
        })
    }

    override fun setBackgroundColor(color: String) {
        if (!COLOR.matches(color)) throw SystemUiError.InvalidInput("`$color` is not `#RRGGBB`.")
        val background = android.graphics.Color.parseColor(color)
        onActivity(Wish.BACKGROUND) { window.decorView.setBackgroundColor(background) }
    }

    override fun keepLaunchScreen() = onActivity(Wish.LAUNCH_SCREEN) {
        if (held == null) {
            held = findViewById<View>(android.R.id.content).also {
                it.viewTreeObserver.addOnPreDrawListener(hold)
            }
        }
    }

    // Not through the activity: the app may be in the background when its data arrives.
    override fun hideLaunchScreen() {
        main.post {
            wishes.remove(Wish.LAUNCH_SCREEN)
            held?.viewTreeObserver?.removeOnPreDrawListener(hold)
            held?.invalidate()
            held = null
        }
    }

    override fun setNavigationBarHiddenAndroid(hidden: Boolean) = onActivity(Wish.BAR_HIDDEN) {
        bars.run {
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            val navigation = WindowInsetsCompat.Type.navigationBars()
            if (hidden) hide(navigation) else show(navigation)
        }
    }

    override fun setNavigationBarStyleAndroid(style: BarStyle) = onActivity(Wish.BAR_STYLE) {
        val light = style == BarStyle.LIGHT
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            // AndroidX sets a flag here that the system ignores once React Native set the status bar.
            val flag = WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
            window.insetsController?.setSystemBarsAppearance(if (light) flag else 0, flag)
        } else {
            bars.isAppearanceLightNavigationBars = light
        }
    }

    /** The next JavaScript asks again if it wants to. */
    override fun javaScriptStopped() {
        hideLaunchScreen()
        main.post { wishes.clear() }
    }

    private val Activity.bars get() = WindowCompat.getInsetsController(window, window.decorView)

    /**
     * Whether it is a screen of React Native, which asks this of each. An ad or a sign-in shows a screen
     * of its own, which the app's wishes are not for.
     */
    private fun isOwn(activity: Activity) = activity is DefaultHardwareBackBtnHandler

    /** Does [work] on the app's screen, or once it is in front. The last [wish] of a kind counts. */
    private fun onActivity(wish: Wish, work: Activity.() -> Unit) {
        main.post {
            val activity = Crosstive.currentActivity?.takeIf(::isOwn)
            done = activity?.let(::WeakReference)
            // The launch screen waits only once.
            if (activity == null || wish != Wish.LAUNCH_SCREEN) wishes[wish] = work
            if (activity == null) return@post
            activity.work()
        }
    }

    private companion object {
        val COLOR = Regex("#[0-9A-Fa-f]{6}")
    }
}
