package io.github.hyodotdev.crosstive.widgets

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.os.Bundle

/** One widget of the app. The build writes a class for each of `widgets` in `crosstive.json`. */
abstract class HomeWidget(private val name: String) : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) =
        WidgetDrawing.draw(context, name)

    /** The user changed the size, and before Android 12 the app picks the face for it. */
    override fun onAppWidgetOptionsChanged(
        context: Context,
        manager: AppWidgetManager,
        id: Int,
        options: Bundle
    ) = WidgetDrawing.draw(context, name)

    companion object {
        /** The app's widgets by their names in `crosstive.json`. The build names the class after each. */
        internal fun all(context: Context): Map<String, ComponentName> =
            AppWidgetManager.getInstance(context).installedProviders
                .map { it.provider }
                .filter { it.packageName == context.packageName && it.className.endsWith(SUFFIX) }
                .associateBy { it.className.substringAfterLast('.').removeSuffix(SUFFIX) }

        private const val SUFFIX = "HomeWidget"
    }
}
