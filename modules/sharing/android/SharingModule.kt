package io.github.hyodotdev.crosstive.sharing

import android.app.PendingIntent
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.Intent
import android.net.Uri
import android.os.Build
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import io.github.hyodotdev.crosstive.Crosstive
import java.io.File
import java.io.IOException
import java.util.UUID
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.selects.select
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/** The Kotlin implementation of the Sharing module. */
class SharingModule : SharingSpec {
    private val context get() = Crosstive.applicationContext

    /** Held while a share sheet is open. */
    private val open = Mutex()

    override suspend fun share(content: ShareContent): ShareResult {
        val shared = withContext(Dispatchers.IO) { Shared(content) }
        if (!open.tryLock()) throw SharingError.Busy()
        try {
            if (Crosstive.currentActivity == null) throw SharingError.Busy()
            val intent = withContext(Dispatchers.IO) { send(shared) }
            return choose(intent, shared.title)
        } finally {
            open.unlock()
        }
    }

    override suspend fun canShare(content: ShareContent): Boolean = withContext(Dispatchers.IO) {
        try {
            Shared(content)
            true
        } catch (_: SharingError) {
            false
        }
    }

    /** The `ACTION_SEND` intent, with the files copied where [SharingFileProvider] serves them. */
    private fun send(shared: Shared): Intent {
        val uris = try {
            copy(shared.files, shared.mimeType)
        } catch (error: IOException) {
            throw SharingError.Failed(error.toString())
        } catch (error: SecurityException) {
            throw SharingError.Failed(error.toString())
        }
        val intent = when {
            uris.size > 1 -> Intent(Intent.ACTION_SEND_MULTIPLE)
                .putParcelableArrayListExtra(Intent.EXTRA_STREAM, ArrayList(uris.map { it.first }))

            else -> Intent(Intent.ACTION_SEND).apply {
                uris.firstOrNull()?.let { putExtra(Intent.EXTRA_STREAM, it.first) }
            }
        }
        intent.type = if (uris.isEmpty()) "text/plain" else shared.mimeType ?: common(uris.map { it.second })
        shared.text?.let { intent.putExtra(Intent.EXTRA_TEXT, it) }
        shared.title?.let {
            intent.putExtra(Intent.EXTRA_SUBJECT, it)
            // The title of the sheet's preview since Android 10.
            intent.putExtra(Intent.EXTRA_TITLE, it)
        }
        if (uris.isNotEmpty()) {
            // The chooser passes the grant to the target only through ClipData.
            val clip =
                ClipData(
                    shared.title.orEmpty(),
                    uris.map { it.second }.toTypedArray(),
                    ClipData.Item(uris[0].first)
                )
            uris.drop(1).forEach { clip.addItem(ClipData.Item(it.first)) }
            intent.clipData = clip
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        return intent
    }

    /**
     * Copies each file to its own folder of a new share, and returns its URI and type. A file
     * whose name gives no type carries [mimeType] in its URI, where the provider reads it.
     */
    private fun copy(files: List<File>, mimeType: String?): List<Pair<Uri, String>> {
        if (files.isEmpty()) return emptyList()
        // A target may read the files after the sheet closes, so the previous share's go now.
        val root = sharedFiles(context)
        root.listFiles()?.forEach { it.deleteRecursively() }
        val share = UUID.randomUUID().toString()
        return files.mapIndexed { index, file ->
            val copy = File(root, "$share/$index/${file.name}")
            copy.parentFile?.mkdirs()
            file.copyTo(copy)
            val named = typeOf(copy)
            val uri = Uri.Builder()
                .scheme("content")
                .authority(authority(context))
                .appendPath(share)
                .appendPath(index.toString())
                .appendPath(file.name)
            if (named == null && mimeType != null) uri.appendQueryParameter(TYPE, mimeType)
            uri.build() to (named ?: mimeType ?: "application/octet-stream")
        }
    }

    /** Opens the system's share sheet and waits until it closes or the user chooses a target. */
    private suspend fun choose(intent: Intent, title: String?): ShareResult = withContext(Dispatchers.Main) {
        val activity = Crosstive.currentActivity as? ComponentActivity ?: throw SharingError.Busy()
        val token = UUID.randomUUID().toString()
        val chosen = CompletableDeferred<ShareResult>()
        val closed = CompletableDeferred<Unit>()
        val report = Intent(context, SharingChoiceReceiver::class.java)
            .putExtra(SharingChoiceReceiver.TOKEN, token)
            // Delivered at once, not behind other apps' broadcasts.
            .addFlags(Intent.FLAG_RECEIVER_FOREGROUND)
        // The chooser adds the chosen component, so the intent must stay mutable.
        val mutable = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0
        val sender =
            PendingIntent.getBroadcast(context, 0, report, mutable or PendingIntent.FLAG_CANCEL_CURRENT)
        val chooser = Intent.createChooser(intent, title, sender.intentSender)
        val launcher =
            activity.activityResultRegistry.register("crosstive-sharing-$token", StartActivityForResult()) {
                closed.complete(Unit)
            }
        // A recreated activity never receives the result.
        val destroyed = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_DESTROY) closed.complete(Unit)
        }
        activity.lifecycle.addObserver(destroyed)
        SharingChoiceReceiver.waiting = token to { target -> chosen.complete(ShareResult(true, target)) }
        try {
            launcher.launch(chooser)
            select {
                chosen.onAwait {}
                closed.onAwait {}
            }
            // The chooser may close before its report of the choice arrives.
            withTimeoutOrNull(LATE_CHOICE_MS) { chosen.await() } ?: ShareResult(false, null)
        } catch (error: ActivityNotFoundException) {
            throw SharingError.Failed(error.toString())
        } finally {
            SharingChoiceReceiver.waiting = null
            launcher.unregister()
            activity.lifecycle.removeObserver(destroyed)
            sender.cancel()
        }
    }

    /** The content, checked: what `share` hands the share sheet. */
    private class Shared(content: ShareContent) {
        val title = content.title?.ifEmpty { null }
        val mimeType = content.mimeType?.ifEmpty { null }?.lowercase()?.also {
            if (!MIME_TYPE.matches(it)) {
                throw SharingError.InvalidInput(
                    "`mimeType` is not a MIME type: $it"
                )
            }
        }
        val files = content.files.orEmpty().map(::file)

        /** Android has one text extra, so a link follows the text on its own line. */
        val text =
            listOfNotNull(content.text?.ifEmpty { null }, content.url?.ifEmpty { null }?.also(::checkLink))
                .joinToString("\n")
                .ifEmpty { null }

        init {
            val empty = text == null && files.isEmpty()
            if (empty) throw SharingError.InvalidInput("Set `text`, `url`, or `files`.")
        }

        private fun checkLink(link: String) {
            val uri = Uri.parse(link)
            if (!uri.isAbsolute || uri.schemeSpecificPart.isNullOrEmpty()) {
                throw SharingError.InvalidInput("`url` is not a URL: $link")
            }
        }

        private fun file(value: String): File {
            val uri = Uri.parse(value)
            val path = uri.path
            if (uri.scheme != "file" || path.isNullOrEmpty()) {
                throw SharingError.InvalidInput("$value is not a file:// URI.")
            }
            return File(path).takeIf { it.isFile && it.canRead() }
                ?: throw SharingError.Unreadable("$value is not a file the app can read.")
        }
    }

    private companion object {
        /** How long a choice may arrive after the sheet closed. */
        const val LATE_CHOICE_MS = 500L

        /** The one type of all [types], the kind alone when only the subtypes differ, or any type. */
        fun common(types: List<String>): String {
            val distinct = types.distinct()
            if (distinct.size == 1) return distinct[0]
            val kinds = distinct.map { it.substringBefore('/') }.distinct()
            return if (kinds.size == 1) "${kinds[0]}/*" else "*/*"
        }
    }
}
