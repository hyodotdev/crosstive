package io.github.hyodotdev.crosstive.widgets

import android.appwidget.AppWidgetManager
import android.os.Build
import android.os.Bundle
import io.github.hyodotdev.crosstive.Crosstive
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the Widgets module. */
class WidgetsModule : WidgetsSpec {
    private val context get() = Crosstive.applicationContext

    override suspend fun show(widget: String, faces: List<WidgetFace>) {
        val call = StoredWidgets.nextCall()
        withContext(Dispatchers.IO) {
            requireWidget(widget)
            faces.check()
            StoredWidgets.save(context, widget, faces, call)
            WidgetDrawing.draw(context, widget)
        }
    }

    override suspend fun clear(widget: String) {
        val call = StoredWidgets.nextCall()
        withContext(Dispatchers.IO) {
            requireWidget(widget)
            StoredWidgets.delete(context, widget, call)
            WidgetDrawing.draw(context, widget)
        }
    }

    override suspend fun placed(): List<PlacedWidget> {
        val manager = AppWidgetManager.getInstance(context)
        return HomeWidget.all(context).flatMap { (name, provider) ->
            manager.getAppWidgetIds(provider).map { PlacedWidget(name, WidgetDrawing.size(manager, it)) }
        }
    }

    override suspend fun requestAddAndroid(widget: String): Boolean {
        val provider = requireWidget(widget)
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false
        val manager = AppWidgetManager.getInstance(context)
        if (!manager.isRequestPinAppWidgetSupported) return false
        val preview = withContext(Dispatchers.IO) { WidgetDrawing.preview(context, widget) }
        val extras = Bundle().apply { putParcelable(AppWidgetManager.EXTRA_APPWIDGET_PREVIEW, preview) }
        return try {
            manager.requestPinAppWidget(provider, extras, null)
        } catch (error: IllegalStateException) {
            throw WidgetsError.Failed("The app is not on the screen.")
        }
    }

    private fun requireWidget(widget: String) =
        HomeWidget.all(context)[widget] ?: throw WidgetsError.UnknownWidget()
}
