package io.github.hyodotdev.crosstive.widgets

import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.os.Bundle
import io.github.hyodotdev.crosstive.Crosstive
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

/** One widget of the app. The build writes a class for each of `widgets` in `crosstive.json`. */
abstract class HomeWidget(private val name: String) : AppWidgetProvider() {
    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) = draw(context)

    /** The user changed the size, and before Android 12 the app picks the face for it. */
    override fun onAppWidgetOptionsChanged(
        context: Context,
        manager: AppWidgetManager,
        id: Int,
        options: Bundle
    ) = draw(context)

    /** Off the main thread, because it reads files. */
    private fun draw(context: Context) {
        val pending: PendingResult? = goAsync()
        Crosstive.scope.launch(Dispatchers.IO) {
            try {
                WidgetDrawing.draw(context, name)
            } finally {
                pending?.finish()
            }
        }
    }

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
