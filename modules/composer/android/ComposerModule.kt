package io.github.hyodotdev.crosstive.composer

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Telephony
import android.view.ViewTreeObserver.OnWindowFocusChangeListener
import android.webkit.MimeTypeMap
import androidx.activity.ComponentActivity
import androidx.core.content.FileProvider
import androidx.core.text.HtmlCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import io.github.hyodotdev.crosstive.Crosstive
import java.io.File
import java.io.IOException
import java.util.UUID
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the Composer module. */
class ComposerModule : ComposerSpec {
    private val context get() = Crosstive.applicationContext

    /** Held while another app writes the message. */
    private val open = Mutex()

    override suspend fun canSendMail(): Boolean = hasApp(sendTo("mailto:"))

    override suspend fun canSendText(): Boolean =
        context.packageManager.hasSystemFeature(PackageManager.FEATURE_TELEPHONY) && hasApp(sendTo("smsto:"))

    override suspend fun mail(mail: Mail): ComposeResult {
        val files = checked(mail.attachments)
        if (!canSendMail()) throw ComposerError.Unavailable()
        return whileOpen {
            val html = mail.body?.takeIf { mail.html == true }
            // The link carries everything but files and styled text, and every mail app reads it.
            if (files.isEmpty() && html == null) return@whileOpen show(sendTo(mailto(mail)))
            val intent = send(copy(files)).onlyFor("mailto:").apply {
                putExtra(Intent.EXTRA_EMAIL, mail.to.orEmpty().toTypedArray())
                putExtra(Intent.EXTRA_CC, mail.cc.orEmpty().toTypedArray())
                putExtra(Intent.EXTRA_BCC, mail.bcc.orEmpty().toTypedArray())
                mail.subject?.let { putExtra(Intent.EXTRA_SUBJECT, it) }
                if (html == null) {
                    mail.body?.let { putExtra(Intent.EXTRA_TEXT, it) }
                } else {
                    val styled = HtmlCompat.fromHtml(html, HtmlCompat.FROM_HTML_MODE_LEGACY)
                    putExtra(Intent.EXTRA_TEXT, styled)
                    putExtra(Intent.EXTRA_HTML_TEXT, html)
                }
            }
            show(intent)
        }
    }

    override suspend fun text(message: TextMessage): ComposeResult {
        val files = checked(message.attachments)
        if (!canSendText()) throw ComposerError.Unavailable()
        return whileOpen {
            val numbers = message.to.orEmpty().joinToString(";")
            if (files.isEmpty()) {
                val intent = sendTo("smsto:" + Uri.encode(numbers, "+;"))
                message.body?.let { intent.putExtra(SMS_BODY, it) }
                return@whileOpen show(intent)
            }
            val intent = send(copy(files))
            // The app the user chose for texts; without one, any app that writes them.
            val chosen = Telephony.Sms.getDefaultSmsPackage(context)
            if (chosen != null) intent.setPackage(chosen) else intent.onlyFor("smsto:")
            if (numbers.isNotEmpty()) intent.putExtra(ADDRESS, numbers)
            message.body?.let {
                intent.putExtra(SMS_BODY, it)
                intent.putExtra(Intent.EXTRA_TEXT, it)
            }
            show(intent)
        }
    }

    private fun sendTo(link: String) = Intent(Intent.ACTION_SENDTO, Uri.parse(link))

    /**
     * Leaves the choice to the apps that answer [link]. Android compares the type of this intent with
     * theirs, and they name none.
     */
    private fun Intent.onlyFor(link: String) = setType(null).apply { selector = sendTo(link) }

    private fun hasApp(intent: Intent) = intent.resolveActivity(context.packageManager) != null

    /** The `mailto:` link of RFC 6068. */
    private fun mailto(mail: Mail): String {
        fun addresses(list: List<String>?) = list.orEmpty().joinToString(",") { Uri.encode(it, "@") }
        val fields = listOf(
            "cc" to addresses(mail.cc),
            "bcc" to addresses(mail.bcc),
            "subject" to Uri.encode(mail.subject.orEmpty()),
            // The RFC ends lines with CR LF.
            "body" to Uri.encode(mail.body.orEmpty().lines().joinToString("\r\n"))
        ).filter { it.second.isNotEmpty() }.joinToString("&") { "${it.first}=${it.second}" }
        return "mailto:" + addresses(mail.to) + if (fields.isEmpty()) "" else "?$fields"
    }

    private suspend fun <T> whileOpen(work: suspend () -> T): T {
        if (!open.tryLock()) throw ComposerError.Busy()
        return try {
            if (Crosstive.currentActivity == null) throw ComposerError.Busy()
            work()
        } finally {
            open.unlock()
        }
    }

    private suspend fun checked(uris: List<String>?): List<File> = withContext(Dispatchers.IO) {
        uris.orEmpty().map { value ->
            val uri = Uri.parse(value)
            val path = uri.path
            if (uri.scheme != "file" || path.isNullOrEmpty()) {
                throw ComposerError.InvalidInput("$value is not a file:// URI.")
            }
            val file = File(path)
            if (!file.isFile) throw ComposerError.Unreadable("$value is not a file.")
            if (!file.canRead()) throw ComposerError.Unreadable("$value cannot be read.")
            file
        }
    }

    /** Copies each file to its own folder, where [ComposerFileProvider] serves it. */
    private suspend fun copy(files: List<File>): List<Uri> = withContext(Dispatchers.IO) {
        // The other app may read the files after the user left it, so the previous ones go now.
        val root = File(context.cacheDir, "crosstive-composer")
        root.listFiles()?.forEach { it.deleteRecursively() }
        val message = UUID.randomUUID().toString()
        try {
            files.mapIndexed { index, file ->
                val copy = File(root, "$message/$index/${file.name}")
                copy.parentFile?.mkdirs()
                file.copyTo(copy)
                FileProvider.getUriForFile(context, "${context.packageName}.crosstive.composer", copy)
            }
        } catch (error: IOException) {
            throw ComposerError.Failed(error.toString())
        }
    }

    /** An `ACTION_SEND` intent with read access to [uris]. */
    private fun send(uris: List<Uri>): Intent {
        val intent = Intent(if (uris.size > 1) Intent.ACTION_SEND_MULTIPLE else Intent.ACTION_SEND)
        if (uris.size > 1) {
            intent.putParcelableArrayListExtra(Intent.EXTRA_STREAM, ArrayList(uris))
        } else {
            uris.firstOrNull()?.let { intent.putExtra(Intent.EXTRA_STREAM, it) }
        }
        val types = uris.map(::typeOf)
        intent.type = when {
            uris.isEmpty() -> "text/plain"
            types.distinct().size == 1 -> types[0]
            else -> "*/*"
        }
        if (uris.isNotEmpty()) {
            // Read access reaches every file only through ClipData.
            intent.clipData = ClipData("", types.toTypedArray(), ClipData.Item(uris[0])).apply {
                uris.drop(1).forEach { addItem(ClipData.Item(it)) }
            }
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        return intent
    }

    private fun typeOf(uri: Uri): String {
        val extension = uri.lastPathSegment.orEmpty().substringAfterLast('.', "").lowercase()
        return MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension) ?: "application/octet-stream"
    }

    /**
     * Opens the other app and waits until the user is back. An activity result cannot tell: an app
     * that opens in its own task answers at once.
     */
    private suspend fun show(intent: Intent): ComposeResult = withContext(Dispatchers.Main) {
        val activity = Crosstive.currentActivity as? ComponentActivity ?: throw ComposerError.Busy()
        val back = CompletableDeferred<Unit>()
        var paused = false
        val lifecycle = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_PAUSE -> paused = true

                Lifecycle.Event.ON_RESUME -> if (paused) back.complete(Unit)

                // A new activity takes over, which this observer never hears from.
                Lifecycle.Event.ON_DESTROY -> back.complete(Unit)

                else -> Unit
            }
        }
        var away = false
        // In split screen this activity stays resumed beside the other app and only loses the focus.
        val focus = OnWindowFocusChangeListener { focused ->
            if (!focused) {
                away = true
            } else if (away && !paused) {
                back.complete(Unit)
            }
        }
        val window = activity.window.decorView
        activity.lifecycle.addObserver(lifecycle)
        window.viewTreeObserver.addOnWindowFocusChangeListener(focus)
        try {
            activity.startActivity(intent)
            back.await()
            ComposeResult.UNKNOWN
        } catch (_: ActivityNotFoundException) {
            throw ComposerError.Unavailable()
        } catch (error: SecurityException) {
            throw ComposerError.Failed(error.toString())
        } finally {
            activity.lifecycle.removeObserver(lifecycle)
            window.viewTreeObserver.removeOnWindowFocusChangeListener(focus)
        }
    }

    private companion object {
        // Extras of the messages app that ships with Android, which others read too.
        const val SMS_BODY = "sms_body"
        const val ADDRESS = "address"
    }
}
