package io.github.hyodotdev.crosstive.clipboard

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.MatrixCursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import java.io.File
import java.io.FileNotFoundException

/** Where `setImage` keeps the picture on the clipboard; outside the cache, which the system may clear. */
internal fun sharedPictures(context: Context) = File(context.noBackupFilesDir, "crosstive-clipboard")

/** The authority of [ClipboardFileProvider], as `android/AndroidManifest.xml` declares it. */
internal fun authority(context: Context) = "${context.packageName}.crosstive.clipboard"

/**
 * Serves the picture `setImage` put on the clipboard, read-only. The app that
 * pastes it may read it because the clipboard grants it the URI.
 */
class ClipboardFileProvider : ContentProvider() {
    override fun onCreate() = true

    private fun file(uri: Uri): File? {
        val context = context ?: return null
        val directory = sharedPictures(context).canonicalFile
        val name = uri.lastPathSegment ?: return null
        return File(directory, name).canonicalFile.takeIf { it.parentFile == directory && it.isFile }
    }

    override fun getType(uri: Uri): String? =
        file(uri)?.let { MimeTypeMap.getSingleton().getMimeTypeFromExtension(it.extension) }

    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
        if (mode != "r") throw SecurityException("The clipboard's picture is read-only.")
        val file = file(uri) ?: throw FileNotFoundException("$uri is no longer on the clipboard.")
        return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
    }

    override fun query(
        uri: Uri,
        projection: Array<out String>?,
        selection: String?,
        selectionArgs: Array<out String>?,
        sortOrder: String?
    ): Cursor? {
        val file = file(uri) ?: return null
        val columns = projection?.filter { it in COLUMNS }?.toTypedArray() ?: COLUMNS
        val values = columns.map { if (it == OpenableColumns.SIZE) file.length() else file.name }
        return MatrixCursor(columns, 1).apply { addRow(values) }
    }

    override fun insert(uri: Uri, values: ContentValues?): Uri? = null

    override fun update(
        uri: Uri,
        values: ContentValues?,
        selection: String?,
        selectionArgs: Array<out String>?
    ) = 0

    override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?) = 0

    private companion object {
        val COLUMNS = arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)
    }
}
