package io.github.hyodotdev.crosstive.sharing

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

/** Where `share` copies files: `<share>/<index>/<name>`, removed at the next share. */
internal fun sharedFiles(context: Context) = File(context.cacheDir, "crosstive-sharing")

/** A MIME type without parameters, as RFC 6838 names them. */
internal val MIME_TYPE = Regex("[a-z0-9][a-z0-9!#$&^_.+-]*/[a-z0-9][a-z0-9!#$&^_.+-]*")

/** The query parameter that holds the type of a file whose name gives none. */
internal const val TYPE = "type"

/** The type the name of [file] gives, or `null`. */
internal fun typeOf(file: File): String? =
    MimeTypeMap.getSingleton().getMimeTypeFromExtension(file.extension.lowercase())

/** The authority of [SharingFileProvider], as `android/AndroidManifest.xml` declares it. */
internal fun authority(context: Context) = "${context.packageName}.crosstive.sharing"

/**
 * Serves the copies `share` made, read-only, and nothing else. The target the
 * user chose may read them because the share sheet grants it their URIs.
 */
class SharingFileProvider : ContentProvider() {
    override fun onCreate() = true

    private fun file(uri: Uri): File? {
        val context = context ?: return null
        val segments = uri.pathSegments
        if (segments.size != 3) return null
        val root = sharedFiles(context).canonicalFile
        val file = File(root, segments.joinToString(File.separator)).canonicalFile
        // `..` in a segment would leave the folder.
        return file.takeIf { it.parentFile?.parentFile?.parentFile == root && it.isFile }
    }

    override fun getType(uri: Uri): String? = file(uri)?.let { file ->
        typeOf(file) ?: uri.getQueryParameter(TYPE)?.takeIf { MIME_TYPE.matches(it) }
    }

    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
        if (mode != "r") throw SecurityException("Shared files are read-only.")
        val file = file(uri) ?: throw FileNotFoundException("$uri is no longer shared.")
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
