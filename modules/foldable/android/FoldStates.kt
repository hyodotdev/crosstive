package io.github.hyodotdev.crosstive.foldable

import android.app.Activity
import android.app.Application
import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Build
import android.os.Bundle
import androidx.window.layout.FoldingFeature
import androidx.window.layout.WindowInfoTracker
import io.github.hyodotdev.crosstive.Crosstive
import kotlin.math.roundToInt
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.conflate
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.emitAll
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.withTimeoutOrNull

/** How the device is folded, first now and then at every change. */
internal object FoldStates {
    private const val FIRST_ANGLE_MS = 500L
    private val context get() = Crosstive.applicationContext

    fun all(): Flow<FoldState?> = combine(features(), angles(), ::foldState).distinctUntilChanged()

    /** The fold in the window of the app's activity, which Android may make anew. */
    @OptIn(ExperimentalCoroutinesApi::class)
    private fun features(): Flow<WindowFold?> =
        activities().distinctUntilChanged().flatMapLatest { activity ->
            if (activity == null) return@flatMapLatest flowOf(null)
            WindowInfoTracker.getOrCreate(activity).windowLayoutInfo(activity).map { info ->
                val feature = info.displayFeatures.filterIsInstance<FoldingFeature>().firstOrNull()
                feature?.let { WindowFold(it, activity.resources.displayMetrics.density) }
            }
        }

    private fun activities(): Flow<Activity?> = callbackFlow {
        val callbacks = object : Application.ActivityLifecycleCallbacks {
            override fun onActivityResumed(activity: Activity) {
                trySend(Crosstive.currentActivity)
            }

            override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) = Unit

            override fun onActivityStarted(activity: Activity) = Unit

            override fun onActivityPaused(activity: Activity) = Unit

            override fun onActivityStopped(activity: Activity) = Unit

            override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) = Unit

            override fun onActivityDestroyed(activity: Activity) = Unit
        }
        val application = context as Application
        application.registerActivityLifecycleCallbacks(callbacks)
        trySend(Crosstive.currentActivity)
        awaitClose { application.unregisterActivityLifecycleCallbacks(callbacks) }
    }

    /** In whole degrees. `null` without a sensor, and while the sensor says nothing. */
    private fun angles(): Flow<Int?> {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return flowOf(null)
        val manager = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
        val sensor = manager.getDefaultSensor(Sensor.TYPE_HINGE_ANGLE) ?: return flowOf(null)
        val angles = callbackFlow {
            val listener = object : SensorEventListener {
                override fun onSensorChanged(event: SensorEvent) {
                    trySend(event.values[0].roundToInt())
                }

                override fun onAccuracyChanged(sensor: Sensor, accuracy: Int) = Unit
            }
            manager.registerListener(listener, sensor, SensorManager.SENSOR_DELAY_UI)
            awaitClose { manager.unregisterListener(listener) }
        }.conflate()
        return flow {
            emit(withTimeoutOrNull(FIRST_ANGLE_MS) { angles.first() })
            emitAll(angles)
        }.distinctUntilChanged()
    }
}

/** Android tells no posture while the window is not across the fold, but the angle says it. */
internal fun foldState(feature: WindowFold?, angle: Int?): FoldState? {
    val posture = when {
        feature != null -> feature.posture
        angle == null -> return null
        angle < 10 -> Posture.CLOSED
        angle > 170 -> Posture.FLAT
        else -> Posture.HALF_OPEN
    }
    return FoldState(posture, angle?.coerceAtLeast(0)?.toUShort(), feature?.fold)
}

/** What Android tells about a fold across the window. */
internal class WindowFold(feature: FoldingFeature, density: Float) {
    val posture = if (feature.state == FoldingFeature.State.HALF_OPENED) Posture.HALF_OPEN else Posture.FLAT
    val fold = Fold(
        direction = if (feature.orientation == FoldingFeature.Orientation.VERTICAL) {
            FoldDirection.VERTICAL
        } else {
            FoldDirection.HORIZONTAL
        },
        x = feature.bounds.left.toDouble() / density,
        y = feature.bounds.top.toDouble() / density,
        width = feature.bounds.width().toDouble() / density,
        height = feature.bounds.height().toDouble() / density,
        partsWindow = feature.isSeparating
    )
}
