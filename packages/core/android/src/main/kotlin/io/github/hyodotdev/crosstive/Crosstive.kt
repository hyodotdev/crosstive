package io.github.hyodotdev.crosstive

import android.app.Activity
import android.app.Application
import android.content.Context
import android.content.pm.PackageManager
import android.os.Bundle
import android.util.Log
import com.facebook.react.modules.core.PermissionAwareActivity
import java.io.File
import java.lang.ref.WeakReference
import java.util.concurrent.atomic.AtomicInteger
import kotlin.coroutines.resume
import kotlinx.coroutines.CancellableContinuation
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** What the host app gives a module. */
object Crosstive {
    private lateinit var application: Application
    private var activity = WeakReference<Activity>(null)

    /** The application context. Set before any module runs. */
    val applicationContext: Context
        get() = application

    /** The activity the user sees, or `null` while the app is in the background. */
    val currentActivity: Activity?
        get() = activity.get()

    /** Runs async members and event sources. A failure in one does not stop the others. */
    val scope = CoroutineScope(
        SupervisorJob() + Dispatchers.Default +
            CoroutineExceptionHandler { _, error ->
                Log.e("Crosstive", "A module failed in the background", error)
            }
    )

    private val requestCodes = AtomicInteger(0x4300)

    /** Android answers one permission request at a time. */
    private val requests = Mutex()

    /** The activity showing a permission prompt, and who waits for the answer. Main thread only. */
    private var prompt: Pair<Activity, CancellableContinuation<Unit>>? = null

    /**
     * Asks the user for the [permissions] the app does not have yet, and
     * returns whether it has all of them. Without an activity on screen it
     * cannot ask, and returns `false`.
     */
    suspend fun requestPermissions(vararg permissions: String): Boolean = requests.withLock {
        val missing = permissions.filterNot(::hasPermission)
        if (missing.isEmpty()) return true
        withContext(Dispatchers.Main) {
            val activity = currentActivity
            if (activity !is PermissionAwareActivity) return@withContext
            val code = requestCodes.incrementAndGet()
            suspendCancellableCoroutine { continuation ->
                prompt = activity to continuation
                activity.requestPermissions(missing.toTypedArray(), code) { answered, _, _ ->
                    if (answered == code) settlePrompt(activity)
                    answered == code
                }
            }
        }
        // An interrupted prompt reports no results, so ask the system instead.
        permissions.all(::hasPermission)
    }

    private fun hasPermission(permission: String): Boolean =
        application.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

    private fun settlePrompt(activity: Activity) {
        val (asked, continuation) = prompt ?: return
        if (asked !== activity) return
        prompt = null
        continuation.resume(Unit)
    }

    internal fun attach(application: Application) {
        this.application = application
        application.registerActivityLifecycleCallbacks(object : Application.ActivityLifecycleCallbacks {
            override fun onActivityResumed(resumed: Activity) {
                activity = WeakReference(resumed)
            }

            override fun onActivityPaused(paused: Activity) {
                if (activity.get() === paused) activity.clear()
            }

            override fun onActivityCreated(created: Activity, state: Bundle?) = Unit

            override fun onActivityStarted(started: Activity) = Unit

            override fun onActivityStopped(stopped: Activity) = Unit

            override fun onActivitySaveInstanceState(saved: Activity, state: Bundle) = Unit

            override fun onActivityDestroyed(destroyed: Activity) = settlePrompt(destroyed)
        })
    }

    private fun directory(parent: File): ByteArray =
        File(parent, "crosstive").apply { mkdirs() }.absolutePath.encodeToByteArray()

    /** Directory for files that must survive app restarts, as UTF-8. Called from C++. */
    @JvmStatic
    fun dataDirUtf8(): ByteArray = directory(application.filesDir)

    /** Directory the system may clear at any time, as UTF-8. Called from C++. */
    @JvmStatic
    fun cacheDirUtf8(): ByteArray = directory(application.cacheDir)
}
