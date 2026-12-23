package io.github.hyodotdev.crosstive.appicon

import android.app.Activity
import android.app.ActivityManager
import android.app.Application
import android.content.Context
import android.os.Bundle
import io.github.hyodotdev.crosstive.Crosstive
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the AppIcon module. */
class AppIconModule : AppIconSpec {
    private val context: Context get() = Crosstive.applicationContext
    private val entries = LauncherEntries(Crosstive.applicationContext)

    /** The entry to turn on once the user leaves the app. */
    @Volatile
    private var next: LauncherEntry? = null

    /** The app's activities that the user may see. Main thread only. */
    private val started = mutableSetOf<Activity>()

    init {
        // Android closes the app when the entry that started it goes away, so this waits until nobody sees it.
        (context as? Application)?.registerActivityLifecycleCallbacks(
            object : Application.ActivityLifecycleCallbacks {
                override fun onActivityStarted(activity: Activity) {
                    started += activity
                }

                override fun onActivityStopped(activity: Activity) {
                    started -= activity
                    if (started.isEmpty() && !activity.isChangingConfigurations && !isCovered()) apply()
                }

                override fun onActivityCreated(activity: Activity, state: Bundle?) = Unit

                override fun onActivityResumed(activity: Activity) = Unit

                override fun onActivityPaused(activity: Activity) = Unit

                override fun onActivitySaveInstanceState(activity: Activity, state: Bundle) = Unit

                override fun onActivityDestroyed(activity: Activity) = Unit
            }
        )
    }

    override fun names(): List<String> = entries.all.mapNotNull { it.name }.sorted()

    override suspend fun current(): String? = (next ?: entries.current())?.name

    override suspend fun set(name: String?) {
        // An app without other icons has the usual one already.
        if (name == null && entries.all.isEmpty()) return
        val entry = entries.find(name) ?: throw AppIconError.NotFound()
        withContext(Dispatchers.Main) {
            // It started before the first call created this module.
            started += Crosstive.currentActivity ?: throw AppIconError.NotVisible()
            next = entry
        }
    }

    /** Whether the app opened a screen of another one, such as the camera, which would close with it. */
    private fun isCovered(): Boolean = context.getSystemService(ActivityManager::class.java).appTasks.any {
        val top = it.taskInfo?.topActivity
        top != null && top.packageName != context.packageName
    }

    private fun apply() {
        val entry = next ?: return
        next = null
        entries.turnOn(entry)
    }
}
