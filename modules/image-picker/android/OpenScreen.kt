package io.github.hyodotdev.crosstive.imagepicker

import android.app.Activity
import android.app.Application
import android.app.Application.ActivityLifecycleCallbacks
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.os.Parcel
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResult
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult
import io.github.hyodotdev.crosstive.Crosstive
import java.io.File
import java.util.UUID
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * A screen of another app or library that is open for a result. Android may replace the activity
 * that waits for it, or end the whole process: the next activity of that class takes over.
 */
internal class OpenScreen private constructor(
    private val application: Application,
    val purpose: Purpose,
    private val key: String,
    /** The class of the activity that receives the result. */
    private val receiver: String,
    /** What the next activity needs to know the result by. */
    private val registry: Bundle,
    /** The activity that opened the screen, unless that was in an earlier process. */
    private val opener: Activity?
) : ActivityLifecycleCallbacks {
    private var activity: Activity? = null
    private var launcher: ActivityResultLauncher<Intent>? = null
    private val result = CompletableDeferred<ActivityResult?>()

    /**
     * The result, or `null` when Android lost it. A file the camera wrote stands in for a lost
     * one. Called on the main thread, once.
     */
    suspend fun await(): ActivityResult? = try {
        if (!result.isCompleted) withContext(Dispatchers.IO) { save() }
        result.await() ?: (purpose as? Purpose.Capture)
            ?.takeIf { it.file.length() > 0 }
            ?.let { ActivityResult(Activity.RESULT_OK, null) }
    } finally {
        settle(null)
        note(application).delete()
    }

    private fun listen(owner: ComponentActivity) {
        activity = owner
        launcher = owner.activityResultRegistry.register(key, StartActivityForResult()) { settle(it) }
    }

    private fun settle(answer: ActivityResult?) {
        if (!result.complete(answer)) return
        application.unregisterActivityLifecycleCallbacks(this)
        launcher?.unregister()
        launcher = null
        activity = null
    }

    override fun onActivityCreated(created: Activity, state: Bundle?) {
        if (created !is ComponentActivity || created.javaClass.name != receiver) return
        // The app template restores no state, which would drop the result.
        created.activityResultRegistry.onRestoreInstanceState(registry)
        listen(created)
    }

    // A result arrives before the activity resumes.
    override fun onActivityPostResumed(resumed: Activity) = lost(resumed)

    override fun onActivityResumed(resumed: Activity) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) lost(resumed)
    }

    private fun lost(resumed: Activity) {
        if (resumed !== opener && resumed.javaClass.name == receiver) settle(null)
    }

    override fun onActivityDestroyed(destroyed: Activity) {
        if (destroyed === activity && destroyed.isFinishing) settle(null)
    }

    override fun onActivityStarted(started: Activity) = Unit

    override fun onActivityPaused(paused: Activity) = Unit

    override fun onActivityStopped(stopped: Activity) = Unit

    override fun onActivitySaveInstanceState(saved: Activity, state: Bundle) = Unit

    /** Writes a note for the next process. Without one, only a process that ends loses the result. */
    private fun save() {
        val parcel = Parcel.obtain()
        try {
            parcel.writeString(Build.FINGERPRINT)
            parcel.writeString(key)
            parcel.writeString(receiver)
            parcel.writeBundle(registry)
            purpose.write(parcel)
            runCatching { note(application).writeBytes(parcel.marshall()) }
        } finally {
            parcel.recycle()
        }
    }

    companion object {
        private fun note(context: Context) = File(context.noBackupFilesDir, "crosstive-image-picker")

        /** Opens [intent] from [owner], on the main thread. */
        fun open(owner: ComponentActivity, purpose: Purpose, intent: Intent): OpenScreen {
            val key = "crosstive-image-picker-${UUID.randomUUID()}"
            val screen =
                OpenScreen(owner.application, purpose, key, owner.javaClass.name, Bundle(), owner)
            screen.listen(owner)
            try {
                screen.launcher?.launch(intent)
            } catch (error: RuntimeException) {
                screen.settle(null)
                throw error
            }
            owner.activityResultRegistry.onSaveInstanceState(screen.registry)
            owner.application.registerActivityLifecycleCallbacks(screen)
            return screen
        }

        /** The screen that was open when the process before this one ended, if any. */
        fun restored(): OpenScreen? {
            val application = Crosstive.applicationContext as Application
            val note = note(application)
            if (!note.exists()) return null
            val screen = runCatching { read(application, note.readBytes()) }.getOrNull()
            if (screen == null) {
                note.delete()
                return null
            }
            application.registerActivityLifecycleCallbacks(screen)
            // An app that does not create the module at launch is too late for the result.
            Crosstive.currentActivity?.let(screen::lost)
            return screen
        }

        private fun read(application: Application, bytes: ByteArray): OpenScreen {
            val parcel = Parcel.obtain()
            try {
                parcel.unmarshall(bytes, 0, bytes.size)
                parcel.setDataPosition(0)
                // Another build of Android may read a parcel differently.
                check(parcel.readString() == Build.FINGERPRINT)
                return OpenScreen(
                    application = application,
                    key = checkNotNull(parcel.readString()),
                    receiver = checkNotNull(parcel.readString()),
                    registry = checkNotNull(parcel.readBundle(OpenScreen::class.java.classLoader)),
                    purpose = Purpose.read(parcel),
                    opener = null
                )
            } finally {
                parcel.recycle()
            }
        }
    }
}
