package io.github.hyodotdev.crosstive.composer

import android.net.Uri
import android.os.ParcelFileDescriptor
import androidx.core.content.FileProvider

/** Serves the copies [ComposerModule] made of the attachments, read-only, and nothing else. */
class ComposerFileProvider : FileProvider() {
    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor? {
        if (mode != "r") throw SecurityException("Attachments are read-only.")
        return super.openFile(uri, mode)
    }
}
