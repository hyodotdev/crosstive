package io.github.hyodotdev.crosstive.sharereceiver

import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import androidx.core.content.IntentCompat
import io.github.hyodotdev.crosstive.Broadcast
import io.github.hyodotdev.crosstive.Crosstive
import java.io.File
import java.io.IOException
import java.util.UUID
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.launch

/** The Kotlin implementation of the ShareReceiver module. */
class ShareReceiverModule : ShareReceiverSpec {
    private val context: Context get() = Crosstive.applicationContext

    /** Keeps the share that started the app until JavaScript listens. */
    private val shares = Broadcast<ReceivedShare>(waits = true)

    init {
        Crosstive.onIntent { intent ->
            if (intent.action != Intent.ACTION_SEND &&
                intent.action != Intent.ACTION_SEND_MULTIPLE
            ) {
                return@onIntent
            }
            // Opening the app from the list of recent apps hands it the old share again.
            if (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return@onIntent
            Crosstive.scope.launch(Dispatchers.IO) { received(intent)?.let(shares::send) }
        }
    }

    override fun received(): Flow<ReceivedShare> = shares.flow

    private fun received(intent: Intent): ReceivedShare? {
        val offered = streams(intent)
        val files = copies(offered)
        val words = words(intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString())
        if (offered.isEmpty() && words.url == null && words.text == null) return null
        val title = intent.getStringExtra(Intent.EXTRA_SUBJECT) ?: intent.getStringExtra(Intent.EXTRA_TITLE)
        return ReceivedShare(
            url = words.url,
            text = words.text,
            title = title?.ifBlank { null },
            files = files,
            unreadableFiles = (offered.size - files.size).toUInt()
        )
    }

    private fun streams(intent: Intent): List<Uri> = when (intent.action) {
        Intent.ACTION_SEND_MULTIPLE ->
            IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri::class.java).orEmpty()

        else -> listOfNotNull(IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java))
    }

    private fun copies(offered: List<Uri>): List<ReceivedFile> {
        val shares = File(context.cacheDir, "crosstive-shares")
        val dayAgo = System.currentTimeMillis() - TimeUnit.DAYS.toMillis(1)
        shares.listFiles()?.filter { it.lastModified() < dayAgo }?.forEach { it.deleteRecursively() }
        val folder = File(shares, UUID.randomUUID().toString())
        return offered.mapIndexedNotNull { index, uri ->
            try {
                // A folder for each, since two files can have one name.
                copy(uri, File(folder, "$index"))
            } catch (error: IOException) {
                null
            } catch (error: RuntimeException) {
                // No access, or whatever else the other app's provider throws.
                null
            }
        }
    }

    private fun copy(uri: Uri, folder: File): ReceivedFile? {
        // Another app could name a private file of this one to have it sent somewhere.
        if (uri.scheme != ContentResolver.SCHEME_CONTENT || isOwn(uri)) return null
        val resolver = context.contentResolver
        val mimeType = resolver.getType(uri)
        val file = File(folder, name(uri))
        resolver.openInputStream(uri)?.use { input ->
            folder.mkdirs()
            file.outputStream().use(input::copyTo)
        } ?: return null
        return ReceivedFile(
            uri = Uri.fromFile(file).toString(),
            name = file.name,
            mimeType = mimeType,
            size = file.length().toDouble()
        )
    }

    private fun isOwn(uri: Uri): Boolean {
        // Android drops the user before the `@`, so `0@my.provider` is `my.provider` too.
        val authority = uri.authority.orEmpty().substringAfterLast('@')
        val provider = context.packageManager.resolveContentProvider(authority, 0)
        return provider?.packageName == context.packageName
    }

    /** The name the other app gives, without the folders it could lead to. */
    private fun name(uri: Uri): String {
        val columns = arrayOf(OpenableColumns.DISPLAY_NAME)
        val given = context.contentResolver.query(uri, columns, null, null, null)?.use { row ->
            if (row.moveToFirst() && !row.isNull(0)) row.getString(0) else null
        }
        val name = (given ?: uri.lastPathSegment).orEmpty().substringAfterLast('/')
        return if (name.isBlank() || name == "." || name == "..") "file" else short(name)
    }

    /** The name with its extension in at most 255 bytes, the most a file name has. */
    private fun short(name: String): String {
        if (name.toByteArray().size <= 255) return name
        val extension = cut(name.substringAfterLast('.', ""), 20)
        return cut(name.substringBeforeLast('.'), 200) + if (extension.isEmpty()) "" else ".$extension"
    }

    private fun cut(text: String, bytes: Int): String {
        var end = text.length
        while (text.take(end).toByteArray().size > bytes) end = text.offsetByCodePoints(end, -1)
        return text.take(end)
    }

    private class Words(val url: String?, val text: String?)

    /** A link and a text, told apart the same way as on iOS. */
    private fun words(shared: String?): Words {
        val text = shared?.trim()?.ifEmpty { null }
        // Alone, a link is as the other app wrote it.
        val url = text?.let { LINK.find(it)?.value }?.let { if (it == text) it else withoutMarks(it) }
        return Words(url, text.takeIf { it != url })
    }

    /** The link without the marks of the sentence around it. A bracket that opens in the link stays. */
    private fun withoutMarks(link: String): String {
        var url = link
        while (url.last() in MARKS || url.last() in BRACKETS) {
            val last = url.last()
            val opening = BRACKETS[last]
            if (opening != null && url.count { it == opening } >= url.count { it == last }) break
            url = url.dropLast(1)
        }
        return url
    }

    private companion object {
        val LINK = Regex("""https?://\S+""")
        const val MARKS = ".,;:!?'\"…。、，．！？；：’”"
        val BRACKETS = mapOf(
            ')' to '(',
            ']' to '[',
            '}' to '{',
            '>' to '<',
            '）' to '（',
            '」' to '「',
            '』' to '『',
            '】' to '【',
            '》' to '《',
            '〉' to '〈',
            '»' to '«'
        )
    }
}
