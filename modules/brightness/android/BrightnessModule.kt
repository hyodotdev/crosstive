package io.github.hyodotdev.crosstive.brightness

import android.app.Activity
import android.app.Application
import android.database.ContentObserver
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE
import io.github.hyodotdev.crosstive.Crosstive
import java.util.WeakHashMap
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.BufferOverflow
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.merge
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * The Kotlin implementation of the Brightness module: the brightness override
 * of each activity's window, which needs no permission and ends when the window
 * leaves the screen. Its state is read and changed on the main thread only.
 */
class BrightnessModule : BrightnessSpec {
    /** What `setBrightness` asked for, from 0 to 1. */
    private var target: Double? = null

    /** Activities whose window the module changed, with the override the window had before. */
    private val previous = WeakHashMap<Activity, Float>()

    /** Ticks when the module changes a window, which leaves the system setting as it is. */
    private val ownChanges =
        MutableSharedFlow<Unit>(extraBufferCapacity = 1, onBufferOverflow = BufferOverflow.DROP_OLDEST)

    init {
        // The override belongs to one window, so each activity that comes to the screen gets it too.
        val application = Crosstive.applicationContext as Application
        application.registerActivityLifecycleCallbacks(
            object : Application.ActivityLifecycleCallbacks {
                override fun onActivityStarted(activity: Activity) = applyTarget(activity)

                override fun onActivityResumed(activity: Activity) = applyTarget(activity)

                override fun onActivityDestroyed(activity: Activity) {
                    previous -= activity
                }

                override fun onActivityCreated(activity: Activity, state: Bundle?) = Unit

                override fun onActivityPaused(activity: Activity) = Unit

                override fun onActivityStopped(activity: Activity) {
                    // The window's override ends with it, and the screen has the user's brightness.
                    if (activity in previous) ownChanges.tryEmit(Unit)
                }

                override fun onActivitySaveInstanceState(activity: Activity, state: Bundle) = Unit
            }
        )
    }

    override suspend fun brightness(): Double = withContext(Dispatchers.Main) {
        current(Crosstive.currentActivity ?: throw BrightnessError.Busy())
    }

    override suspend fun setBrightness(value: Double): Unit = withContext(Dispatchers.Main) {
        val activity = Crosstive.currentActivity ?: throw BrightnessError.Busy()
        // NaN is no brightness, so the screen stays as it is.
        if (value.isNaN()) return@withContext
        target = value.coerceIn(0.0, 1.0)
        applyTarget(activity)
    }

    override suspend fun restore(): Unit = withContext(Dispatchers.Main) { putBack() }

    override fun changed(): Flow<BrightnessChange> = merge(systemChanges(), ownChanges)
        .map { BrightnessChange(current(Crosstive.currentActivity)) }
        .flowOn(Dispatchers.Main)
        .distinctUntilChanged()

    override fun javaScriptStopped() {
        // Only the JavaScript that is gone could restore what it set.
        Crosstive.scope.launch(Dispatchers.Main) { putBack() }
    }

    private fun applyTarget(activity: Activity) {
        val target = target ?: return
        val window = activity.window ?: return
        val attributes = window.attributes
        previous.getOrPut(activity) { attributes.screenBrightness }
        attributes.screenBrightness = target.toFloat()
        window.attributes = attributes
        ownChanges.tryEmit(Unit)
    }

    private fun putBack() {
        target = null
        for ((activity, brightness) in previous) {
            val window = activity.window ?: continue
            val attributes = window.attributes
            attributes.screenBrightness = brightness
            window.attributes = attributes
        }
        previous.clear()
        ownChanges.tryEmit(Unit)
    }

    /** The brightness [activity]'s window shows, or the user's brightness without one. */
    private fun current(activity: Activity?): Double {
        val override = activity?.window?.attributes?.screenBrightness ?: BRIGHTNESS_OVERRIDE_NONE
        val target = target
        // The window holds a Float, so the Double that was asked for reads back as it was.
        return when {
            target != null && override == target.toFloat() -> target
            override >= 0 -> override.coerceAtMost(1f).toDouble()
            else -> systemBrightness()
        }
    }

    /** Ticks when the user or auto-brightness changes the system setting; registered while collected. */
    private fun systemChanges(): Flow<Unit> = callbackFlow {
        val resolver = Crosstive.applicationContext.contentResolver
        val observer = object : ContentObserver(Handler(Looper.getMainLooper())) {
            override fun onChange(selfChange: Boolean) {
                trySend(Unit)
            }
        }
        resolver.registerContentObserver(
            Settings.System.getUriFor(Settings.System.SCREEN_BRIGHTNESS),
            false,
            observer
        )
        awaitClose { resolver.unregisterContentObserver(observer) }
    }

    /** The user's brightness, which Android keeps from 1 to 255; a few devices use a larger range. */
    private fun systemBrightness(): Double {
        val resolver = Crosstive.applicationContext.contentResolver
        val level = Settings.System.getInt(resolver, Settings.System.SCREEN_BRIGHTNESS, MAX_LEVEL)
        return ((level - MIN_LEVEL).toDouble() / (MAX_LEVEL - MIN_LEVEL)).coerceIn(0.0, 1.0)
    }

    private companion object {
        const val MIN_LEVEL = 1
        const val MAX_LEVEL = 255
    }
}
