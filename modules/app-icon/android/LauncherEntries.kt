package io.github.hyodotdev.crosstive.appicon

import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager

/** An entry of the app in the launcher, which the build writes for each icon. */
internal class LauncherEntry(val component: ComponentName, val name: String?, val isOnAtFirst: Boolean)

/** The entries, named `AppIcon_<name>`. One of them is on; the usual one has no name. */
internal class LauncherEntries(private val context: Context) {
    val all: List<LauncherEntry> by lazy {
        val flags = PackageManager.GET_ACTIVITIES or PackageManager.MATCH_DISABLED_COMPONENTS
        val activities = context.packageManager.getPackageInfo(context.packageName, flags).activities
        activities.orEmpty().filter { it.name.substringAfterLast('.').startsWith(PREFIX) }.map {
            val name = it.name.substringAfterLast(PREFIX).ifEmpty { null }
            LauncherEntry(ComponentName(context, it.name), name, it.enabled)
        }
    }

    fun find(name: String?): LauncherEntry? = all.firstOrNull { it.name == name }

    /** The one that is on, or `null` after an update that came without it. */
    fun current(): LauncherEntry? = all.firstOrNull(::isOn)

    fun turnOn(entry: LauncherEntry) {
        // The new one first, so the launcher never sees an app without an icon.
        for (one in all.sortedByDescending { it === entry }) {
            if (isOn(one) == (one === entry)) continue
            val state = if (one === entry) {
                PackageManager.COMPONENT_ENABLED_STATE_ENABLED
            } else {
                PackageManager.COMPONENT_ENABLED_STATE_DISABLED
            }
            context.packageManager.setComponentEnabledSetting(
                one.component,
                state,
                PackageManager.DONT_KILL_APP
            )
        }
    }

    private fun isOn(entry: LauncherEntry) =
        when (context.packageManager.getComponentEnabledSetting(entry.component)) {
            PackageManager.COMPONENT_ENABLED_STATE_ENABLED -> true
            PackageManager.COMPONENT_ENABLED_STATE_DEFAULT -> entry.isOnAtFirst
            else -> false
        }

    private companion object {
        const val PREFIX = "AppIcon_"
    }
}
