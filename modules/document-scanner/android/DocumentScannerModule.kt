package io.github.hyodotdev.crosstive.documentscanner

import android.app.Activity
import android.app.ActivityManager
import android.content.IntentSender
import android.graphics.BitmapFactory
import android.net.Uri
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResult
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.contract.ActivityResultContracts.StartIntentSenderForResult
import androidx.core.net.toUri
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailability
import com.google.mlkit.common.MlKitException
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult
import io.github.hyodotdev.crosstive.Crosstive
import java.io.File
import java.io.FileNotFoundException
import java.io.IOException
import java.util.UUID
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the DocumentScanner module. */
class DocumentScannerModule : DocumentScannerSpec {
    private val context get() = Crosstive.applicationContext

    /** Held while the scanner is open. */
    private val open = Mutex()

    override suspend fun isAvailable(): Boolean {
        val services = GoogleApiAvailability.getInstance().isGooglePlayServicesAvailable(context)
        val memory = ActivityManager.MemoryInfo()
        context.getSystemService(ActivityManager::class.java).getMemoryInfo(memory)
        return services == ConnectionResult.SUCCESS && memory.totalMem >= LEAST_MEMORY
    }

    override suspend fun scan(options: ScanOptions?): ScannedDocument? {
        if (!isAvailable()) throw DocumentScannerError.Unavailable()
        if (!open.tryLock()) throw DocumentScannerError.Busy()
        try {
            val result = withContext(Dispatchers.Main) {
                val screen = screen(activity(), options)
                // Android may have made the activity again in the meantime.
                show(activity(), screen)
            }
            if (result.resultCode != Activity.RESULT_OK) return null
            val scan = GmsDocumentScanningResult.fromActivityResultIntent(result.data) ?: return null
            return withContext(Dispatchers.IO) { keep(scan) }
        } finally {
            open.unlock()
        }
    }

    private fun activity() =
        Crosstive.currentActivity as? ComponentActivity ?: throw DocumentScannerError.Busy()

    /** What opens the scanner of Google Play services. */
    private suspend fun screen(activity: Activity, options: ScanOptions?): IntentSender {
        val wanted = GmsDocumentScannerOptions.Builder()
            .setScannerMode(GmsDocumentScannerOptions.SCANNER_MODE_FULL)
            .setGalleryImportAllowed(options?.galleryAndroid == true)
        if (options?.pdf == true) {
            wanted.setResultFormats(
                GmsDocumentScannerOptions.RESULT_FORMAT_JPEG,
                GmsDocumentScannerOptions.RESULT_FORMAT_PDF
            )
        } else {
            wanted.setResultFormats(GmsDocumentScannerOptions.RESULT_FORMAT_JPEG)
        }
        options?.pageLimit?.let { wanted.setPageLimit(it.coerceIn(1u, Int.MAX_VALUE.toUInt()).toInt()) }
        return suspendCancellableCoroutine { continuation ->
            GmsDocumentScanning.getClient(wanted.build()).getStartScanIntent(activity)
                .addOnSuccessListener { continuation.resume(it) }
                .addOnFailureListener { continuation.resumeWithException(reason(it)) }
        }
    }

    private fun reason(error: Exception): DocumentScannerError =
        if ((error as? MlKitException)?.errorCode == MlKitException.UNSUPPORTED) {
            DocumentScannerError.Unavailable()
        } else {
            DocumentScannerError.Failed(error.message ?: error.toString())
        }

    /** Opens [screen] and returns its result. */
    private suspend fun show(activity: ComponentActivity, screen: IntentSender): ActivityResult =
        suspendCancellableCoroutine { continuation ->
            lateinit var launcher: ActivityResultLauncher<IntentSenderRequest>
            lateinit var destroyed: LifecycleEventObserver

            fun finish(result: Result<ActivityResult>) {
                launcher.unregister()
                activity.lifecycle.removeObserver(destroyed)
                if (continuation.isActive) continuation.resumeWith(result)
            }
            launcher = activity.activityResultRegistry.register(
                "crosstive-document-scanner-${UUID.randomUUID()}",
                StartIntentSenderForResult()
            ) { finish(Result.success(it)) }
            // A recreated activity never receives the result, and the scanner would stay busy.
            destroyed = LifecycleEventObserver { _, event ->
                if (event == Lifecycle.Event.ON_DESTROY) {
                    finish(
                        Result.failure(
                            DocumentScannerError.Failed(
                                "Android replaced the app's activity and lost the result."
                            )
                        )
                    )
                }
            }
            activity.lifecycle.addObserver(destroyed)
            // A cancelled call, such as on a reload, drops its result when the scanner closes.
            continuation.invokeOnCancellation {
                activity.runOnUiThread {
                    launcher.unregister()
                    activity.lifecycle.removeObserver(destroyed)
                }
            }
            launcher.launch(IntentSenderRequest.Builder(screen).build())
        }

    /** Moves the files into a folder of this scan, since Google Play services reuses its own. */
    private fun keep(scan: GmsDocumentScanningResult): ScannedDocument {
        val folder = File(context.cacheDir, "crosstive-document-scanner/${UUID.randomUUID()}")
        try {
            folder.mkdirs()
            val pages = scan.pages.orEmpty().mapIndexed { index, page ->
                val file = copy(page.imageUri, File(folder, "page-${index + 1}.jpg"))
                val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                BitmapFactory.decodeFile(file.path, size)
                ScannedPage(file.toUri().toString(), size.outWidth.toUInt(), size.outHeight.toUInt())
            }
            val pdf = scan.pdf?.let { copy(it.uri, File(folder, "document.pdf")) }
            return ScannedDocument(pages, pdf?.toUri()?.toString())
        } catch (error: IOException) {
            folder.deleteRecursively()
            throw DocumentScannerError.Failed(error.toString())
        }
    }

    private fun copy(from: Uri, to: File): File {
        val input = context.contentResolver.openInputStream(from) ?: throw FileNotFoundException("$from")
        input.use { source -> to.outputStream().use { source.copyTo(it) } }
        return to
    }

    private companion object {
        /** The scanner refuses devices with less than 1.7 GB of memory. */
        const val LEAST_MEMORY = 1_700_000_000L
    }
}
