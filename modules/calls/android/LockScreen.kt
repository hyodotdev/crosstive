package io.github.hyodotdev.crosstive.calls

import android.app.Activity
import android.app.Application
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import androidx.annotation.RequiresApi
import com.facebook.react.modules.core.PermissionAwareActivity
import io.github.hyodotdev.crosstive.Crosstive
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/** Lets the app's screen come over the lock screen while there is a call, and only then. */
@RequiresApi(Build.VERSION_CODES.O)
internal object LockScreen : Application.ActivityLifecycleCallbacks {
    /** The activities that show the app, and whether each may be over the lock screen. Main thread only. */
    private val screens = mutableMapOf<Activity, Boolean>()

    fun begin() = (Crosstive.applicationContext as Application).registerActivityLifecycleCallbacks(this)

    /** A call came or went. */
    fun update() {
        Crosstive.scope.launch(Dispatchers.Main) { screens.keys.toList().forEach(::update) }
    }

    private fun update(activity: Activity) {
        val shows = CallCenter.all().isNotEmpty()
        if (screens.put(activity, shows) == shows) return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            activity.setShowWhenLocked(shows)
            activity.setTurnScreenOn(shows)
        } else {
            @Suppress("DEPRECATION")
            val flags = WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
            if (shows) activity.window.addFlags(flags) else activity.window.clearFlags(flags)
        }
    }

    override fun onActivityCreated(activity: Activity, state: Bundle?) {
        // Only React Native's own: the screen of a library must stay behind the lock.
        if (activity !is PermissionAwareActivity) return
        screens[activity] = false
        update(activity)
    }

    override fun onActivityDestroyed(activity: Activity) {
        screens -= activity
    }

    override fun onActivityStarted(activity: Activity) = Unit

    override fun onActivityResumed(activity: Activity) = Unit

    override fun onActivityPaused(activity: Activity) = Unit

    override fun onActivityStopped(activity: Activity) = Unit

    override fun onActivitySaveInstanceState(activity: Activity, state: Bundle) = Unit
}
