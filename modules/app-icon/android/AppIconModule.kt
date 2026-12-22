package io.github.hyodotdev.crosstive.appicon

import android.app.Activity
import android.app.Application
import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import android.os.Bundle
import io.github.hyodotdev.crosstive.Crosstive

/**
 * The Kotlin implementation of the AppIcon module. The build writes a second
 * entry for the launcher per icon, named `AppIcon_<name>`, and one of them is on.
 */
class AppIconModule : AppIconSpec {
    private val context: Context get() = Crosstive.applicationContext

    /** The entry to turn on once the user leaves the app. */
    @Volatile
    private var next: Entry? = null

    private class Entry(val component: ComponentName, val name: String?, val isOnAtFirst: Boolean)

    private val entries: List<Entry> by lazy {
        val flags = PackageManager.GET_ACTIVITIES or PackageManager.MATCH_DISABLED_COMPONENTS
        val activities = context.packageManager.getPackageInfo(context.packageName, flags).activities
        activities.orEmpty().filter { it.name.substringAfterLast('.').startsWith(PREFIX) }.map {
            val name = it.name.substringAfterLast(PREFIX).ifEmpty { null }
            Entry(ComponentName(context, it.name), name, it.enabled)
        }
    }

    init {
        // Android closes the app when the entry that started it goes away, so this waits until nobody sees it.
        (context as? Application)?.registerActivityLifecycleCallbacks(
            object : Application.ActivityLifecycleCallbacks {
                override fun onActivityStopped(activity: Activity) {
                    if (!activity.isChangingConfigurations) apply()
                }

                override fun onActivityCreated(activity: Activity, state: Bundle?) = Unit

                override fun onActivityStarted(activity: Activity) = Unit

                override fun onActivityResumed(activity: Activity) = Unit

                override fun onActivityPaused(activity: Activity) = Unit

                override fun onActivitySaveInstanceState(activity: Activity, state: Bundle) = Unit

                override fun onActivityDestroyed(activity: Activity) = Unit
            }
        )
    }

    override fun names(): List<String> = entries.mapNotNull { it.name }.sorted()

    override suspend fun current(): String? = (next ?: entries.firstOrNull(::isOn))?.name

    override suspend fun set(name: String?) {
        // An app without other icons has the usual one already.
        if (name == null && entries.isEmpty()) return
        val entry = entries.firstOrNull { it.name == name } ?: throw AppIconError.NotFound()
        if (Crosstive.currentActivity == null) throw AppIconError.NotVisible()
        next = entry
    }

    private fun isOn(entry: Entry) =
        when (context.packageManager.getComponentEnabledSetting(entry.component)) {
            PackageManager.COMPONENT_ENABLED_STATE_ENABLED -> true
            PackageManager.COMPONENT_ENABLED_STATE_DEFAULT -> entry.isOnAtFirst
            else -> false
        }

    private fun apply() {
        val on = next ?: return
        next = null
        // The new one first, so the launcher never sees an app without an icon.
        for (entry in entries.sortedByDescending { it === on }) {
            if (isOn(entry) == (entry === on)) continue
            val state = if (entry === on) {
                PackageManager.COMPONENT_ENABLED_STATE_ENABLED
            } else {
                PackageManager.COMPONENT_ENABLED_STATE_DISABLED
            }
            context.packageManager.setComponentEnabledSetting(
                entry.component,
                state,
                PackageManager.DONT_KILL_APP
            )
        }
    }

    private companion object {
        const val PREFIX = "AppIcon_"
    }
}
