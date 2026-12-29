package io.github.hyodotdev.crosstive.screencapture

import android.app.Activity
import android.app.Application
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.view.WindowManager
import android.view.WindowManager.LayoutParams.FLAG_SECURE
import io.github.hyodotdev.crosstive.Crosstive
import java.io.File
import java.io.IOException
import java.util.Collections
import java.util.UUID
import java.util.WeakHashMap
import java.util.function.Consumer
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.emptyFlow
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * The Kotlin implementation of the ScreenCapture module: the secure flag of
 * each activity's window, which keeps it out of screenshots, recordings,
 * casting, and the recent apps. Its state is read and changed on the main thread only.
 */
class ScreenCaptureModule : ScreenCaptureSpec {
    /** In the order they were prevented. */
    private val tags = LinkedHashSet<String>()

    /** Activities whose flag the module set. A flag the app set itself stays. */
    private val flagged: MutableSet<Activity> = Collections.newSetFromMap(WeakHashMap())

    /** Activities between started and stopped, which a screenshot can show. */
    private val started: MutableSet<Activity> = Collections.newSetFromMap(WeakHashMap())

    private val application = Crosstive.applicationContext as Application

    init {
        // The flag belongs to one window, so each activity gets it before it shows.
        application.registerActivityLifecycleCallbacks(
            object : Application.ActivityLifecycleCallbacks {
                override fun onActivityCreated(activity: Activity, state: Bundle?) = flagIfPrevented(activity)

                override fun onActivityStarted(activity: Activity) {
                    started += activity
                    flagIfPrevented(activity)
                }

                override fun onActivityResumed(activity: Activity) = flagIfPrevented(activity)

                override fun onActivityStopped(activity: Activity) {
                    started -= activity
                }

                override fun onActivityDestroyed(activity: Activity) {
                    flagged -= activity
                    started -= activity
                }

                override fun onActivityPaused(activity: Activity) = Unit

                override fun onActivitySaveInstanceState(activity: Activity, state: Bundle) = Unit
            }
        )
    }

    override suspend fun prevent(tag: String): Unit = withContext(Dispatchers.Main) {
        tags += tag
        // In the background no activity is started, and the next one gets the flag when it is created.
        for (activity in started) flagIfPrevented(activity)
        Crosstive.currentActivity?.let(::flagIfPrevented)
    }

    override suspend fun allow(tag: String): Unit = withContext(Dispatchers.Main) {
        if (tags.remove(tag) && tags.isEmpty()) unflagAll()
    }

    override suspend fun preventedTags(): List<String> = withContext(Dispatchers.Main) { tags.toList() }

    override suspend fun isRecording(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) return false
        return withContext(Dispatchers.Main) {
            val windows = application.getSystemService(WindowManager::class.java)
            val callback = Consumer<Int> {}
            val state = windows.addScreenRecordingCallback(application.mainExecutor, callback)
            windows.removeScreenRecordingCallback(callback)
            state == WindowManager.SCREEN_RECORDING_STATE_VISIBLE
        }
    }

    override suspend fun capture(options: CaptureOptions): CapturedImage {
        val picture = withContext(Dispatchers.Main) { ViewPicture.draw(options.view) }
        return withContext(Dispatchers.IO) {
            val directory = File(application.cacheDir, "crosstive-screen-capture")
            val jpeg = options.format == CaptureFormat.JPEG
            val file = File(directory, "${UUID.randomUUID()}.${if (jpeg) "jpg" else "png"}")
            try {
                directory.mkdirs()
                // It tells of a full disk only with its answer.
                val written = file.outputStream().use { output ->
                    if (jpeg) {
                        val quality = options.quality?.takeUnless { it.isNaN() } ?: 0.9f
                        val percent = (quality.coerceIn(0f, 1f) * 100).roundToInt()
                        ViewPicture.onWhite(picture).compress(Bitmap.CompressFormat.JPEG, percent, output)
                    } else {
                        picture.compress(Bitmap.CompressFormat.PNG, 100, output)
                    }
                }
                if (!written) throw IOException("The picture could not be written.")
            } catch (error: IOException) {
                file.delete()
                throw ScreenCaptureError.Failed(error.toString())
            } catch (_: OutOfMemoryError) {
                file.delete()
                throw ScreenCaptureError.Failed("There is not enough memory for the picture.")
            }
            CapturedImage(Uri.fromFile(file).toString(), picture.width.toUInt(), picture.height.toUInt())
        }
    }

    /** Android reports a screenshot to each started activity that registered for it. */
    override fun screenshotTaken(): Flow<Screenshot> {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) return emptyFlow()
        return callbackFlow {
            val callback = Activity.ScreenCaptureCallback {
                trySend(Screenshot(takenAt = System.currentTimeMillis().toDouble()))
            }
            val registered: MutableSet<Activity> = Collections.newSetFromMap(WeakHashMap())
            val follower = object : Application.ActivityLifecycleCallbacks {
                override fun onActivityStarted(activity: Activity) {
                    if (registered.add(activity)) {
                        activity.registerScreenCaptureCallback(activity.mainExecutor, callback)
                    }
                }

                override fun onActivityStopped(activity: Activity) {
                    if (registered.remove(activity)) activity.unregisterScreenCaptureCallback(callback)
                }

                override fun onActivityCreated(activity: Activity, state: Bundle?) = Unit

                override fun onActivityResumed(activity: Activity) = Unit

                override fun onActivityPaused(activity: Activity) = Unit

                override fun onActivitySaveInstanceState(activity: Activity, state: Bundle) = Unit

                override fun onActivityDestroyed(activity: Activity) = Unit
            }
            application.registerActivityLifecycleCallbacks(follower)
            // The activity on screen started before the module existed, so `started` lacks it.
            for (activity in started + listOfNotNull(Crosstive.currentActivity)) {
                follower.onActivityStarted(activity)
            }
            awaitClose {
                application.unregisterActivityLifecycleCallbacks(follower)
                for (activity in registered) activity.unregisterScreenCaptureCallback(callback)
                registered.clear()
            }
        }.flowOn(Dispatchers.Main)
    }

    /** Whether a recording shows the app's windows; Android tells an app only about its own. */
    override fun recordingChanged(): Flow<RecordingChange> {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.VANILLA_ICE_CREAM) return emptyFlow()
        return callbackFlow {
            val windows = application.getSystemService(WindowManager::class.java)
            val callback = Consumer<Int> { state ->
                trySend(state == WindowManager.SCREEN_RECORDING_STATE_VISIBLE)
            }
            val initial = windows.addScreenRecordingCallback(application.mainExecutor, callback)
            trySend(initial == WindowManager.SCREEN_RECORDING_STATE_VISIBLE)
            awaitClose { windows.removeScreenRecordingCallback(callback) }
        }
            .flowOn(Dispatchers.Main)
            .distinctUntilChanged()
            // The state when the listener subscribed is where changes start from, not a change.
            .drop(1)
            .map(::RecordingChange)
    }

    override fun javaScriptStopped() {
        // Only the JavaScript that is gone could allow its tags.
        Crosstive.scope.launch(Dispatchers.Main) {
            tags.clear()
            unflagAll()
        }
    }

    private fun flagIfPrevented(activity: Activity) {
        val window = activity.window ?: return
        if (tags.isEmpty() || window.attributes.flags and FLAG_SECURE != 0) return
        window.addFlags(FLAG_SECURE)
        flagged += activity
    }

    private fun unflagAll() {
        for (activity in flagged) activity.window?.clearFlags(FLAG_SECURE)
        flagged.clear()
    }
}
