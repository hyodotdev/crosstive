package io.github.hyodotdev.crosstive.systemui

import android.app.Activity
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.ViewTreeObserver
import android.view.WindowInsetsController
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import io.github.hyodotdev.crosstive.Crosstive

/** The Kotlin implementation of the SystemUi module. */
class SystemUiModule : SystemUiSpec {
    private val main = Handler(Looper.getMainLooper())

    /** The view whose frames wait. The system keeps its start screen until the first one. */
    private var held: View? = null
    private val hold = ViewTreeObserver.OnPreDrawListener { false }

    override fun setBackgroundColor(color: String) {
        if (!COLOR.matches(color)) throw SystemUiError.InvalidColor()
        val background = android.graphics.Color.parseColor(color)
        onActivity { window.decorView.setBackgroundColor(background) }
    }

    override fun keepLaunchScreen() = onActivity {
        if (held == null) {
            held = findViewById<View>(android.R.id.content).also {
                it.viewTreeObserver.addOnPreDrawListener(hold)
            }
        }
    }

    // Not through the activity: the app may be in the background when its data arrives.
    override fun hideLaunchScreen() {
        main.post {
            held?.viewTreeObserver?.removeOnPreDrawListener(hold)
            held?.invalidate()
            held = null
        }
    }

    override fun setNavigationBarHiddenAndroid(hidden: Boolean) = onActivity {
        bars.run {
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            val navigation = WindowInsetsCompat.Type.navigationBars()
            if (hidden) hide(navigation) else show(navigation)
        }
    }

    override fun setNavigationBarStyleAndroid(style: BarStyle) = onActivity {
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
    override fun javaScriptStopped() = hideLaunchScreen()

    private val Activity.bars get() = WindowCompat.getInsetsController(window, window.decorView)

    /** Looks for the activity on the main thread, where one that is starting has resumed. */
    private fun onActivity(work: Activity.() -> Unit) {
        main.post { Crosstive.currentActivity?.work() }
    }

    private companion object {
        val COLOR = Regex("#[0-9A-Fa-f]{6}")
    }
}
