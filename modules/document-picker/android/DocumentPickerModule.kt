package io.github.hyodotdev.crosstive.documentpicker

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import io.github.hyodotdev.crosstive.Crosstive
import java.io.File
import java.io.FileNotFoundException
import java.io.IOException
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the DocumentPicker module. */
class DocumentPickerModule : DocumentPickerSpec {
    private val context get() = Crosstive.applicationContext

    /** What the last pick copied. */
    private val copies get() = File(context.cacheDir, "crosstive-document-picker")

    /** Held while a file browser is open. */
    private val open = Mutex()

    override suspend fun pick(options: PickOptions): List<PickedDocument> {
        val types = options.types.orEmpty().map { checkType(it, wildcard = true) }.distinct()
        val multiple = options.multiple == true
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(types.singleOrNull() ?: "*/*")
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple)
        if (types.size > 1) intent.putExtra(Intent.EXTRA_MIME_TYPES, types.toTypedArray())
        return whileOpen {
            val result = show(intent) ?: return@whileOpen emptyList()
            val chosen = result.clipData
                ?.let { clip -> (0 until clip.itemCount).mapNotNull { clip.getItemAt(it).uri } }
                ?: listOfNotNull(result.data)
            val uris = if (multiple) chosen else chosen.take(1)
            if (uris.isEmpty()) return@whileOpen emptyList()
            withContext(Dispatchers.IO) {
                reading {
                    val previous = copies.listFiles().orEmpty()
                    val documents = if (options.copy == false) {
                        uris.map { keep(it, result.flags) }
                    } else {
                        copyAll(uris)
                    }
                    previous.forEach { it.deleteRecursively() }
                    documents
                }
            }
        }
    }

    override suspend fun save(uri: String, options: SaveOptions): Boolean {
        val source = Uri.parse(uri).takeIf { it.scheme == "file" }?.path?.let(::File)
            ?: throw DocumentPickerError.InvalidInput("$uri is not a file:// URI.")
        if (!source.isFile || !source.canRead()) throw DocumentPickerError.Unreadable()
        val type = options.mimeType?.let { checkType(it, wildcard = false) }
            ?: typeOf(source.name)
            ?: "application/octet-stream"
        val offered = options.name?.takeIf { it.isNotBlank() }
        val name = offered?.let { withExtension(safeName(it), type) } ?: source.name
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(type)
            .putExtra(Intent.EXTRA_TITLE, name)
        return whileOpen {
            val target = show(intent)?.data ?: return@whileOpen false
            withContext(Dispatchers.IO) { write(source, target) }
            true
        }
    }

    private suspend fun <T> whileOpen(work: suspend () -> T): T {
        if (!open.tryLock()) throw DocumentPickerError.Busy()
        return try {
            work()
        } finally {
            open.unlock()
        }
    }

    /** Opens the system's file browser and returns its result, or `null` when the user left it. */
    private suspend fun show(intent: Intent): Intent? = withContext(Dispatchers.Main) {
        val activity = Crosstive.currentActivity as? ComponentActivity ?: throw DocumentPickerError.Busy()
        suspendCancellableCoroutine { continuation ->
            lateinit var launcher: ActivityResultLauncher<Intent>
            lateinit var destroyed: LifecycleEventObserver

            fun finish(result: Result<Intent?>) {
                launcher.unregister()
                activity.lifecycle.removeObserver(destroyed)
                if (continuation.isActive) continuation.resumeWith(result)
            }
            launcher = activity.activityResultRegistry.register(
                "crosstive-document-picker-${UUID.randomUUID()}",
                StartActivityForResult()
            ) { finish(Result.success(if (it.resultCode == Activity.RESULT_OK) it.data else null)) }
            // A recreated activity never receives the result, and the picker would stay busy.
            destroyed = LifecycleEventObserver { _, event ->
                if (event == Lifecycle.Event.ON_DESTROY) {
                    finish(
                        Result.failure(
                            DocumentPickerError.Failed(
                                "Android replaced the app's activity and lost the result."
                            )
                        )
                    )
                }
            }
            activity.lifecycle.addObserver(destroyed)
            // A cancelled call, such as on a reload, drops its result when the browser closes.
            continuation.invokeOnCancellation {
                activity.runOnUiThread {
                    launcher.unregister()
                    activity.lifecycle.removeObserver(destroyed)
                }
            }
            try {
                launcher.launch(intent)
            } catch (_: ActivityNotFoundException) {
                finish(Result.failure(DocumentPickerError.Unavailable()))
            }
        }
    }

    private fun <T> reading(work: () -> T): T = try {
        work()
    } catch (error: IOException) {
        throw DocumentPickerError.Failed(error.toString())
    } catch (error: RuntimeException) {
        // No access, or whatever else the other app's provider throws.
        throw DocumentPickerError.Failed(error.toString())
    }

    /** The system's URI, with read access that survives a restart when the provider allows it. */
    private fun keep(uri: Uri, flags: Int): PickedDocument {
        if (flags and Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION != 0) {
            try {
                context.contentResolver.takePersistableUriPermission(
                    uri,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION
                )
            } catch (_: SecurityException) {
                // The provider grants access only until the app's process ends.
            }
        }
        val about = describe(uri)
        return PickedDocument(
            uri.toString(),
            about.name,
            about.size,
            context.contentResolver.getType(uri),
            about.modifiedAt
        )
    }

    /** Copies each file to its own folder. */
    private fun copyAll(uris: List<Uri>): List<PickedDocument> {
        val copied = mutableListOf<File>()
        return try {
            uris.map { uri ->
                val about = describe(uri)
                val type = context.contentResolver.getType(uri)
                val name = withExtension(safeName(about.name), type)
                val file = File(File(copies, UUID.randomUUID().toString()), name)
                file.parentFile?.mkdirs()
                copied += file
                val input =
                    context.contentResolver.openInputStream(uri) ?: throw FileNotFoundException("$uri")
                input.use { from -> file.outputStream().use { from.copyTo(it) } }
                // The original's date, since the copy was just written.
                PickedDocument(
                    Uri.fromFile(file).toString(),
                    file.name,
                    file.length().toDouble(),
                    type,
                    about.modifiedAt
                )
            }
        } catch (error: Exception) {
            copied.forEach { it.parentFile?.deleteRecursively() }
            throw error
        }
    }

    private class About(val name: String, val size: Double?, val modifiedAt: Double?)

    /** What the provider reports. All columns are asked for, since a plain content provider lacks some. */
    private fun describe(uri: Uri): About {
        val fallback = uri.lastPathSegment.orEmpty()
        context.contentResolver.query(uri, null, null, null, null)?.use { cursor ->
            if (!cursor.moveToFirst()) return@use

            fun column(name: String) = cursor.getColumnIndex(name).takeIf { it >= 0 && !cursor.isNull(it) }
            return About(
                name = column(OpenableColumns.DISPLAY_NAME)?.let(cursor::getString) ?: fallback,
                size = column(OpenableColumns.SIZE)?.let(cursor::getLong)?.toDouble(),
                modifiedAt = column(DocumentsContract.Document.COLUMN_LAST_MODIFIED)
                    ?.let(cursor::getLong)
                    ?.takeIf { it > 0 }
                    ?.toDouble()
            )
        }
        return About(fallback, null, null)
    }

    /** Writes [source] into the document the user created, and removes it again on failure. */
    private fun write(source: File, target: Uri) {
        val resolver = context.contentResolver
        try {
            val output = resolver.openOutputStream(target, "wt") ?: throw FileNotFoundException("$target")
            output.use { to -> source.inputStream().use { it.copyTo(to) } }
        } catch (error: Exception) {
            try {
                DocumentsContract.deleteDocument(resolver, target)
            } catch (_: Exception) {
                // The provider keeps the empty document.
            }
            throw DocumentPickerError.Failed(error.toString())
        }
    }

    private companion object {
        /** A MIME type without parameters, as RFC 6838 names them. */
        val MIME_TYPE = Regex("^[a-z0-9][a-z0-9!#$&^_.+-]*/[a-z0-9][a-z0-9!#$&^_.+-]*$")

        // The kinds iOS has a file type for, or every file. KDoc cannot hold `/*`: Kotlin nests comments.
        val WILDCARD = Regex("^(image|video|audio|text|font|model|application|\\*)/\\*$")

        /** Characters a file name cannot hold, or that would leave its folder. */
        val UNSAFE = Regex("[/\\\\\\u0000-\\u001f\\u007f]")

        fun checkType(type: String, wildcard: Boolean): String {
            val normal = type.trim().lowercase()
            if (MIME_TYPE.matches(normal) || (wildcard && WILDCARD.matches(normal))) return normal
            throw DocumentPickerError.InvalidInput("`$type` is not a MIME type.")
        }

        fun typeOf(name: String): String? =
            MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast('.', "").lowercase())

        /** The start of [text] in at most [bytes] bytes; a file name has at most 255. */
        fun cut(text: String, bytes: Int): String {
            var end = text.length
            while (text.take(end).toByteArray().size > bytes) end = text.offsetByCodePoints(end, -1)
            return text.take(end)
        }

        /** A name that stays inside its folder: no separators, no leading dots, not too long. */
        fun safeName(name: String): String {
            val cleaned = name.replace(UNSAFE, "_").trim().trimStart('.')
            val stem = cut(cleaned.substringBeforeLast('.', cleaned), 200)
            val extension = cut(cleaned.substringAfterLast('.', ""), 20)
            return when {
                stem.isEmpty() -> "document"
                extension.isEmpty() -> stem
                else -> "$stem.$extension"
            }
        }

        /** Adds the extension of [type] to a name that has none, so other apps can tell the type. */
        fun withExtension(name: String, type: String?): String {
            if (name.contains('.')) return name
            val extension = type?.let(MimeTypeMap.getSingleton()::getExtensionFromMimeType) ?: return name
            return "$name.$extension"
        }
    }
}
