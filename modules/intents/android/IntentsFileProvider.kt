package io.github.hyodotdev.crosstive.intents

import android.content.Context
import android.net.Uri
import android.os.ParcelFileDescriptor
import androidx.core.content.FileProvider
import java.io.File
import java.io.IOException
import java.util.UUID

/** Serves the copies of the files [IntentsModule] opened, read-only, and nothing else. */
class IntentsFileProvider : FileProvider() {
    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor? {
        if (mode != "r") throw SecurityException("The file is read-only.")
        return super.openFile(uri, mode)
    }

    companion object {
        /** Copies a file to where the provider serves it, and returns its address there. */
        fun share(context: Context, path: String?): Uri {
            val file = path?.let(::File)?.takeIf { it.isFile } ?: throw IntentsError.FileUnreadable()
            // The other app may read a copy after the user left it, so the previous one goes now.
            val root = File(context.cacheDir, "crosstive-intents")
            root.deleteRecursively()
            val copy = File(root, "${UUID.randomUUID()}/${file.name}")
            copy.parentFile?.mkdirs()
            try {
                file.copyTo(copy)
            } catch (error: IOException) {
                throw IntentsError.FileUnreadable()
            }
            return getUriForFile(context, "${context.packageName}.crosstive.intents", copy)
        }
    }
}
