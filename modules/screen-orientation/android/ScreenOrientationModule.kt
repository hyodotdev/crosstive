package io.github.hyodotdev.crosstive.screenorientation

import android.app.Activity
import android.app.Application
import android.content.pm.ActivityInfo
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.hardware.display.DisplayManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Display
import io.github.hyodotdev.crosstive.Crosstive
import java.util.WeakHashMap
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.flowOn
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.onStart
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/**
 * The Kotlin implementation of the ScreenOrientation module: the requested
 * orientation of each activity, and the rotation of its display. Its state is
 * read and changed on the main thread only.
 */
class ScreenOrientationModule : ScreenOrientationSpec {
    /** The lock JavaScript asked for. */
    private var lock: OrientationLock? = null

    /** Activities the module locked, with the requested orientation each had before, as from the manifest. */
    private val previous = WeakHashMap<Activity, Int>()

    private val displays = Crosstive.applicationContext.getSystemService(DisplayManager::class.java)

    init {
        // The requested orientation belongs to one activity, so each one that starts gets the lock too.
        val application = Crosstive.applicationContext as Application
        application.registerActivityLifecycleCallbacks(
            object : Application.ActivityLifecycleCallbacks {
                override fun onActivityCreated(activity: Activity, state: Bundle?) = applyLock(activity)

                override fun onActivityStarted(activity: Activity) = applyLock(activity)

                override fun onActivityDestroyed(activity: Activity) {
                    previous -= activity
                }

                override fun onActivityResumed(activity: Activity) = Unit

                override fun onActivityPaused(activity: Activity) = Unit

                override fun onActivityStopped(activity: Activity) = Unit

                override fun onActivitySaveInstanceState(activity: Activity, state: Bundle) = Unit
            }
        )
    }

    override suspend fun orientation(): Orientation = withContext(Dispatchers.Main) { read(display()) }

    override suspend fun lock(lock: OrientationLock): Unit = withContext(Dispatchers.Main) {
        val activity = lockable()
        this@ScreenOrientationModule.lock = lock
        applyLock(activity)
        // The display turns after this, and not at all where the device shows the app between bars.
        withTimeoutOrNull(TURN_MS) {
            while (this@ScreenOrientationModule.lock == lock && read(display()) !in lock.allowed) {
                delay(READ_INTERVAL_MS)
            }
        }
    }

    override suspend fun supports(lock: OrientationLock): Boolean = withContext(Dispatchers.Main) {
        try {
            lockable()
            true
        } catch (_: ScreenOrientationError) {
            false
        }
    }

    override suspend fun unlock(): Unit = withContext(Dispatchers.Main) { release() }

    override suspend fun currentLock(): OrientationLock? = withContext(Dispatchers.Main) { lock }

    /** The display listener also reports a turn by 180 degrees, which changes no configuration. */
    override fun changed(): Flow<OrientationChange> = callbackFlow {
        var reading: Job? = null
        val listener = object : DisplayManager.DisplayListener {
            override fun onDisplayChanged(displayId: Int) {
                // `rotation` still has the old value here, and no callback tells when it has the new one.
                reading?.cancel()
                reading = launch {
                    repeat(READS_AFTER_CHANGE) {
                        trySend(read(display()))
                        delay(READ_INTERVAL_MS)
                    }
                }
            }

            override fun onDisplayAdded(displayId: Int) = Unit

            override fun onDisplayRemoved(displayId: Int) = Unit
        }
        displays.registerDisplayListener(listener, Handler(Looper.getMainLooper()))
        awaitClose { displays.unregisterDisplayListener(listener) }
    }
        // The orientation when the listener subscribed is where changes start from, not a change.
        .onStart { emit(read(display())) }
        .flowOn(Dispatchers.Main)
        .distinctUntilChanged()
        .drop(1)
        .map(::OrientationChange)

    override fun javaScriptStopped() {
        // Only the JavaScript that is gone could unlock what it locked.
        Crosstive.scope.launch(Dispatchers.Main) { release() }
    }

    /** The activity to lock, or why `lock` refuses; every lock is the same to Android. */
    private fun lockable(): Activity {
        val activity = Crosstive.currentActivity ?: throw ScreenOrientationError.Busy()
        // Android turns a window in split screen or a freeform window with the display, whatever it asks.
        if (activity.isInMultiWindowMode || ignoresOrientation(activity)) {
            throw ScreenOrientationError.Unavailable()
        }
        return activity
    }

    private fun applyLock(activity: Activity) {
        val requested = lock?.requested ?: return
        val before = activity.requestedOrientation
        if (before == requested) {
            // Android keeps the lock when it makes the activity anew, whose own wish is in the manifest.
            previous.getOrPut(activity) {
                activity.packageManager.getActivityInfo(activity.componentName, 0).screenOrientation
            }
            return
        }
        try {
            activity.requestedOrientation = requested
        } catch (_: IllegalStateException) {
            // Android 8.0 refuses a fixed orientation to a translucent or floating activity, such as
            // a sign-in or review sheet of another library; it keeps the orientation it had.
            return
        }
        previous.getOrPut(activity) { before }
    }

    private fun release() {
        lock = null
        for ((activity, orientation) in previous) activity.requestedOrientation = orientation
        previous.clear()
    }

    /** The display the app shows on, or the built-in one while it is in the background. */
    private fun display(): Display {
        val activity = Crosstive.currentActivity
        return if (activity != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            activity.display
        } else {
            displays.getDisplay(Display.DEFAULT_DISPLAY)
        }
    }

    /** Android 16 lets a large screen turn an app that targets it, unless the app is a game or opted out. */
    private fun ignoresOrientation(activity: Activity): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.BAKLAVA) return false
        val info = activity.applicationInfo
        return info.targetSdkVersion >= Build.VERSION_CODES.BAKLAVA &&
            info.category != ApplicationInfo.CATEGORY_GAME &&
            activity.resources.configuration.smallestScreenWidthDp >= LARGE_SCREEN_DP &&
            !(info.targetSdkVersion == Build.VERSION_CODES.BAKLAVA && optedOut(activity))
    }

    /** The opt-out an app targeting Android 16 may set on the activity or on the application. */
    private fun optedOut(activity: Activity): Boolean {
        val packages = activity.packageManager
        val reads = listOf(
            { packages.getProperty(ALLOW_RESTRICTED_RESIZABILITY, activity.componentName) },
            { packages.getProperty(ALLOW_RESTRICTED_RESIZABILITY, activity.packageName) }
        )
        for (read in reads) {
            try {
                return read().boolean
            } catch (_: PackageManager.NameNotFoundException) {
                continue
            }
        }
        return false
    }

    private companion object {
        const val LARGE_SCREEN_DP = 600

        /** Two seconds in all; the new rotation arrives about 0.1 seconds after the change. */
        const val READS_AFTER_CHANGE = 40
        const val READ_INTERVAL_MS = 50L

        /** The longest `lock` waits for the display. */
        const val TURN_MS = 1_000L

        const val ALLOW_RESTRICTED_RESIZABILITY =
            "android.window.PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY"

        /** Indexed by `Display.rotation`: Android turns a phone 90 degrees to landscape. */
        val UPRIGHT_PORTRAIT = listOf(
            Orientation.PORTRAIT,
            Orientation.LANDSCAPE_LEFT,
            Orientation.PORTRAIT_DOWN,
            Orientation.LANDSCAPE_RIGHT
        )

        /** Indexed by `Display.rotation`: Android turns a tablet 270 degrees to portrait. */
        val UPRIGHT_LANDSCAPE = listOf(
            Orientation.LANDSCAPE_LEFT,
            Orientation.PORTRAIT_DOWN,
            Orientation.LANDSCAPE_RIGHT,
            Orientation.PORTRAIT
        )

        /** Which way [display] is turned, from its rotation and the shape of its panel when upright. */
        fun read(display: Display): Orientation {
            val mode = display.mode
            val turns = if (mode.physicalWidth <= mode.physicalHeight) UPRIGHT_PORTRAIT else UPRIGHT_LANDSCAPE
            return turns[display.rotation]
        }
    }
}

/** The ways a lock lets the display turn. */
private val OrientationLock.allowed: Set<Orientation>
    get() = when (this) {
        OrientationLock.PORTRAIT -> setOf(Orientation.PORTRAIT)

        OrientationLock.PORTRAIT_DOWN -> setOf(Orientation.PORTRAIT_DOWN)

        OrientationLock.ANY_PORTRAIT -> setOf(Orientation.PORTRAIT, Orientation.PORTRAIT_DOWN)

        OrientationLock.LANDSCAPE_LEFT -> setOf(Orientation.LANDSCAPE_LEFT)

        OrientationLock.LANDSCAPE_RIGHT -> setOf(Orientation.LANDSCAPE_RIGHT)

        OrientationLock.ANY_LANDSCAPE -> setOf(Orientation.LANDSCAPE_LEFT, Orientation.LANDSCAPE_RIGHT)

        // Android may keep the display upside down for the first of these, see `requested`.
        OrientationLock.ALL_BUT_DOWN, OrientationLock.ALL -> Orientation.entries.toSet()
    }

/**
 * The requested orientation for a lock. Locks with a choice follow the user's
 * rotation lock: with auto-rotate off they stay in the first way they allow.
 */
private val OrientationLock.requested: Int
    get() = when (this) {
        OrientationLock.PORTRAIT -> ActivityInfo.SCREEN_ORIENTATION_PORTRAIT

        OrientationLock.PORTRAIT_DOWN -> ActivityInfo.SCREEN_ORIENTATION_REVERSE_PORTRAIT

        OrientationLock.ANY_PORTRAIT -> ActivityInfo.SCREEN_ORIENTATION_USER_PORTRAIT

        OrientationLock.LANDSCAPE_LEFT -> ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE

        OrientationLock.LANDSCAPE_RIGHT -> ActivityInfo.SCREEN_ORIENTATION_REVERSE_LANDSCAPE

        OrientationLock.ANY_LANDSCAPE -> ActivityInfo.SCREEN_ORIENTATION_USER_LANDSCAPE

        // Android has no value for three ways; `user` leaves out upside down where the device does.
        OrientationLock.ALL_BUT_DOWN -> ActivityInfo.SCREEN_ORIENTATION_USER

        OrientationLock.ALL -> ActivityInfo.SCREEN_ORIENTATION_FULL_USER
    }
