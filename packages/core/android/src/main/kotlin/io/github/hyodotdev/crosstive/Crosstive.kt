package io.github.hyodotdev.crosstive

import android.Manifest
import android.app.Activity
import android.app.Application
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.Log
import androidx.appcompat.app.AppCompatDelegate
import com.facebook.react.ReactApplication
import com.facebook.react.ReactInstanceEventListener
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.ReactContext
import com.facebook.react.jstasks.HeadlessJsTaskConfig
import com.facebook.react.jstasks.HeadlessJsTaskContext
import com.facebook.react.modules.core.PermissionAwareActivity
import java.io.File
import java.lang.ref.WeakReference
import java.util.WeakHashMap
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean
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

    /**
     * Whether the app is dark. AppCompat is asked first: the first web view of a process resets the
     * appearance that the app set itself in the activity's resources.
     */
    fun isDark(context: Context): Boolean = when (AppCompatDelegate.getDefaultNightMode()) {
        AppCompatDelegate.MODE_NIGHT_YES -> true

        AppCompatDelegate.MODE_NIGHT_NO -> false

        else -> {
            val night = context.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK
            night == Configuration.UI_MODE_NIGHT_YES
        }
    }

    /**
     * Opens the app, for a notification or a widget. The system's own launch intent names the icon that
     * is on now, and opens nothing once the app has changed it.
     */
    fun launchIntent(): Intent? {
        val packages = application.packageManager
        val intent = packages.getLaunchIntentForPackage(application.packageName) ?: return null
        val screen = intent.component?.let { packages.getActivityInfo(it, 0).targetActivity } ?: return intent
        return intent.setClassName(application, screen)
    }

    /** The small icon of a notification: the app's `ic_notification` drawable, or its launcher icon. */
    val notificationIcon: Int
        get() = application.resources.getIdentifier("ic_notification", "drawable", application.packageName)
            .takeIf { it != 0 } ?: application.applicationInfo.icon

    /**
     * The address of a file. React Native names one that is bundled with a release build by its
     * resource, which is in [folder]: `raw`, or `drawable` for a picture.
     */
    fun uri(source: String, folder: String): Uri {
        val uri = Uri.parse(source)
        if (uri.scheme != null) return uri
        return Uri.parse("android.resource://${application.packageName}/$folder/$source")
    }

    /** Runs async members and event sources. A failure in one does not stop the others. */
    val scope = CoroutineScope(
        SupervisorJob() + Dispatchers.Default +
            CoroutineExceptionHandler { _, error ->
                Log.e("Crosstive", "A module failed in the background", error)
            }
    )

    // Both are read and written on the main thread only.
    private val intentListeners = mutableListOf<(Intent) -> Unit>()

    /** The newest intents, for a listener that subscribes after they arrived. */
    private val keptIntents = ArrayDeque<Intent>()

    /** The intents modules already received, by identity. */
    private val seenIntents = WeakHashMap<Intent, Unit>()

    /**
     * Receives the intent each activity starts with and every later one, on
     * the main thread, each once. A new listener first receives the newest
     * [KEPT_INTENTS] from before it subscribed, oldest first, so it checks
     * that an intent is its own. Off the main thread it subscribes once that
     * thread is free. Call the result, on any thread, to stop.
     */
    fun onIntent(listener: (Intent) -> Unit): () -> Unit {
        val stopped = AtomicBoolean()
        // Registered in place of the listener: nothing reaches it once it stopped.
        val guarded = { intent: Intent -> if (!stopped.get()) listener(intent) }
        // One step on the main thread: no intent arrives between the kept ones and the next.
        MainThread.run {
            keptIntents.toList().forEach(guarded)
            if (!stopped.get()) intentListeners += guarded
        }
        return {
            stopped.set(true)
            MainThread.run { intentListeners -= guarded }
        }
    }

    /**
     * The app template calls this from `MainActivity.onCreate` when Android restores the
     * activity, whose intent modules received before the process ended.
     */
    fun onRestored(activity: Activity) {
        activity.intent?.let { seenIntents[it] = Unit }
    }

    /** The app template calls this from `MainActivity.onNewIntent`. */
    fun onNewIntent(intent: Intent) = MainThread.run {
        // Before Android 13 the first read unpacks every extra, and fails at a class only the
        // sender has. After that the extras before it can be read.
        try {
            intent.hasExtra("")
        } catch (_: RuntimeException) {
        }
        seenIntents[intent] = Unit
        keptIntents += intent
        if (keptIntents.size > KEPT_INTENTS) keptIntents.removeFirst()
        intentListeners.toList().forEach { it(intent) }
    }

    /** How many intents a later listener still receives. */
    private const val KEPT_INTENTS = 8

    /** Names the bridges of the modules to create when the app starts; the build writes it. */
    private const val LAUNCH_MODULES = "io.github.hyodotdev.crosstive.startsAtLaunch"

    /** Creates the modules that set `startsAtLaunch`. One that fails reports it at its first call. */
    private fun launchModules() {
        val packages = application.packageManager
        val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val flags = PackageManager.ApplicationInfoFlags.of(PackageManager.GET_META_DATA.toLong())
            packages.getApplicationInfo(application.packageName, flags)
        } else {
            @Suppress("DEPRECATION")
            packages.getApplicationInfo(application.packageName, PackageManager.GET_META_DATA)
        }
        val bridges = info.metaData?.getString(LAUNCH_MODULES) ?: return
        for (bridge in bridges.split(',')) {
            try {
                Class.forName(bridge).getMethod("launch").invoke(null)
            } catch (error: ReflectiveOperationException) {
                Log.e("Crosstive", "Could not start $bridge with the app", error)
            }
        }
    }

    /**
     * Runs [work] while JavaScript runs, for work Android hands the app in the
     * background. Starts JavaScript when no activity did, and keeps its timers
     * going without one. Keep what JavaScript must get until it listens.
     */
    suspend fun <T> withJavaScript(work: suspend () -> T): T {
        val tasks = HeadlessJsTaskContext.getInstance(reactContext())
        val task = withContext(Dispatchers.Main) {
            tasks.startTask(HeadlessJsTaskConfig(BACKGROUND_TASK, Arguments.createMap(), 0, true))
        }
        try {
            return work()
        } finally {
            tasks.finishTask(task)
        }
    }

    /** The task `crosstive` registers in JavaScript, which runs until [withJavaScript] ends it. */
    private const val BACKGROUND_TASK = "CrosstiveBackground"

    /** React Native's context, once JavaScript has run `index.js`. */
    private suspend fun reactContext(): ReactContext = withContext(Dispatchers.Main) {
        val host = checkNotNull((application as? ReactApplication)?.reactHost) { "The app has no React host" }
        host.currentReactContext ?: suspendCancellableCoroutine { continuation ->
            val listener = object : ReactInstanceEventListener {
                override fun onReactContextInitialized(context: ReactContext) {
                    host.removeReactInstanceEventListener(this)
                    if (continuation.isActive) continuation.resume(context)
                }
            }
            host.addReactInstanceEventListener(listener)
            continuation.invokeOnCancellation { host.removeReactInstanceEventListener(listener) }
            host.start()
        }
    }

    private val requestCodes = AtomicInteger(0x4300)

    /** Android answers one permission request at a time. */
    private val requests = Mutex()

    /** How often the user answered for each permission. */
    private val answers = ConcurrentHashMap<String, Int>()

    /** Whether the user can answer [requestPermissions] now: the app is on screen, or under a prompt. */
    val canAskPermissions: Boolean
        get() = currentActivity != null || requests.isLocked

    /** The activity showing a permission prompt, and who waits for the answer. Main thread only. */
    private var prompt: Pair<Activity, CancellableContinuation<Unit>>? = null

    /**
     * Asks the user for the [permissions] the app does not have yet, and
     * returns whether it has all of them. Without an activity on screen it
     * cannot ask, and returns `false`. Called again while the prompt is open, it
     * returns the answer to that one.
     */
    suspend fun requestPermissions(vararg permissions: String): Boolean {
        val before = permissions.associateWith(answers::get)
        return requests.withLock {
            ask(permissions.filter { !hasPermission(it) && answers[it] == before[it] })
            // An interrupted prompt reports no results, so ask the system instead.
            permissions.all(::hasPermission)
        }
    }

    private suspend fun ask(missing: List<String>) {
        if (missing.isEmpty()) return
        withContext(Dispatchers.Main) {
            val activity = currentActivity
            if (activity !is PermissionAwareActivity) return@withContext
            val code = requestCodes.incrementAndGet()
            // Some releases of Android 12 ignore a request for the exact location alone.
            val asked =
                if (Manifest.permission.ACCESS_FINE_LOCATION in missing) {
                    (missing + Manifest.permission.ACCESS_COARSE_LOCATION).distinct()
                } else {
                    missing
                }
            suspendCancellableCoroutine { continuation ->
                prompt = activity to continuation
                activity.requestPermissions(asked.toTypedArray(), code) { answered, _, _ ->
                    if (answered == code) settlePrompt(activity)
                    answered == code
                }
            }
            for (permission in missing) {
                answers[permission] = (answers[permission] ?: 0) + 1
                keep(permission, activity)
            }
        }
    }

    /** What the user said about [permissions] so far, without asking. */
    fun permissionAccess(vararg permissions: String): PermissionAccess = when {
        permissions.all(::hasPermission) -> PermissionAccess.GRANTED
        permissions.any { refusal(it).exists() || isRefused(it, currentActivity) } -> PermissionAccess.DENIED
        else -> PermissionAccess.NOT_ASKED
    }

    /**
     * Android tells a refusal from a prompt closed unanswered only until the second
     * refusal, so the first one is kept, until the user allows it.
     */
    private fun keep(permission: String, activity: Activity) {
        val refusal = refusal(permission)
        if (hasPermission(permission)) {
            refusal.delete()
        } else if (isRefused(permission, activity)) {
            refusal.parentFile?.mkdirs()
            refusal.createNewFile()
        }
    }

    private fun isRefused(permission: String, activity: Activity?): Boolean =
        activity?.shouldShowRequestPermissionRationale(permission) == true

    /** A file that exists once the user refused [permission]. */
    private fun refusal(permission: String) =
        File(application.noBackupFilesDir, "crosstive-refused/$permission")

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
                // The prompt is gone. React Native gives its answer to the last caller only,
                // which another library may be.
                settlePrompt(resumed)
            }

            override fun onActivityPaused(paused: Activity) {
                if (activity.get() === paused) activity.clear()
            }

            override fun onActivityCreated(created: Activity, state: Bundle?) {
                val intent = created.intent ?: return
                // An activity made anew, or opened from the recent apps, repeats an old intent.
                val isOld = state != null || seenIntents.containsKey(intent) ||
                    intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0
                if (!isOld) onNewIntent(intent)
            }

            override fun onActivityStarted(started: Activity) = Unit

            override fun onActivityStopped(stopped: Activity) = Unit

            override fun onActivitySaveInstanceState(saved: Activity, state: Bundle) = Unit

            override fun onActivityDestroyed(destroyed: Activity) = settlePrompt(destroyed)
        })
        launchModules()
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
