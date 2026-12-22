package io.github.hyodotdev.crosstive.intents

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.Intent as AndroidIntent
import android.net.Uri
import android.webkit.MimeTypeMap
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResult
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import io.github.hyodotdev.crosstive.Crosstive
import java.io.File
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the Intents module. */
class IntentsModule : IntentsSpec {
    private val context get() = Crosstive.applicationContext

    /** Held while a screen that [start] opened is there. */
    private val open = Mutex()

    override suspend fun start(intent: Intent): IntentResult {
        if (!open.tryLock()) throw IntentsError.Busy()
        try {
            val request = withContext(Dispatchers.IO) { intent.toAndroid() }
            val answer = withContext(Dispatchers.Main) { show(request) }
            return IntentResult(
                completed = answer.resultCode == Activity.RESULT_OK,
                code = answer.resultCode,
                data = answer.data?.dataString,
                extras =
                    answer.data
                        ?.extras
                        ?.toJson()
                        .orEmpty()
            )
        } finally {
            open.unlock()
        }
    }

    override suspend fun openApp(packageName: String) = withContext(Dispatchers.Main) {
        val activity = Crosstive.currentActivity ?: throw IntentsError.Busy()
        // Android 11 hides other apps, so asking for their first screen may find nothing.
        val intent =
            AndroidIntent(AndroidIntent.ACTION_MAIN)
                .addCategory(AndroidIntent.CATEGORY_LAUNCHER)
                .setPackage(packageName)
                .addFlags(AndroidIntent.FLAG_ACTIVITY_NEW_TASK)
        launching { activity.startActivity(intent) }
    }

    private fun Intent.toAndroid(): AndroidIntent {
        val given = data?.let(Uri::parse)
        val uri = if (given?.scheme == "file") IntentsFileProvider.share(context, given.path) else given
        val type = mimeType ?: given?.takeIf { it.scheme == "file" }?.path?.let(::typeOf)
        return AndroidIntent(action ?: AndroidIntent.ACTION_VIEW).also { intent ->
            // Setting one of the two alone clears the other.
            intent.setDataAndType(uri, type)
            packageName?.let { app ->
                className?.let { intent.setClassName(app, it) } ?: intent.setPackage(app)
            }
            categories?.forEach(intent::addCategory)
            extras?.let { intent.putExtras(it.toBundle()) }
            flags?.let { intent.addFlags(it.toInt()) }
            if (uri?.scheme == "content") {
                intent.addFlags(AndroidIntent.FLAG_GRANT_READ_URI_PERMISSION)
                intent.clipData = ClipData.newRawUri(null, uri)
            }
        }
    }

    private fun typeOf(path: String): String =
        MimeTypeMap.getSingleton().getMimeTypeFromExtension(File(path).extension.lowercase())
            ?: "application/octet-stream"

    private suspend fun show(intent: AndroidIntent): ActivityResult {
        val activity = Crosstive.currentActivity as? ComponentActivity ?: throw IntentsError.Busy()
        return suspendCancellableCoroutine { continuation ->
            lateinit var launcher: ActivityResultLauncher<AndroidIntent>
            lateinit var destroyed: LifecycleEventObserver

            fun close() {
                launcher.unregister()
                activity.lifecycle.removeObserver(destroyed)
            }

            fun finish(result: Result<ActivityResult>) {
                close()
                if (continuation.isActive) continuation.resumeWith(result)
            }
            launcher =
                activity.activityResultRegistry.register(
                    "crosstive-intents-${UUID.randomUUID()}",
                    StartActivityForResult()
                ) { finish(Result.success(it)) }
            // A recreated activity never receives the answer.
            destroyed =
                LifecycleEventObserver { _, event ->
                    if (event == Lifecycle.Event.ON_DESTROY) {
                        finish(Result.success(ActivityResult(Activity.RESULT_CANCELED, null)))
                    }
                }
            activity.lifecycle.addObserver(destroyed)
            // A cancelled call, such as on a reload, drops its answer.
            continuation.invokeOnCancellation { activity.runOnUiThread(::close) }
            try {
                launching { launcher.launch(intent) }
            } catch (error: IntentsError) {
                finish(Result.failure(error))
            }
        }
    }

    private fun launching(action: () -> Unit) = try {
        action()
    } catch (error: ActivityNotFoundException) {
        throw IntentsError.NoApp()
    } catch (error: SecurityException) {
        throw IntentsError.NotAllowed(error.message ?: error.toString())
    }
}
