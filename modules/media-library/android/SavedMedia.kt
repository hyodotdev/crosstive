package io.github.hyodotdev.crosstive.medialibrary

import android.graphics.BitmapFactory
import android.media.MediaMetadataRetriever
import android.webkit.MimeTypeMap
import java.io.File
import java.util.UUID

/** A photo or a video as its content says, whatever its name ends with. */
internal class SavedMedia private constructor(val file: File, val type: String, val isVideo: Boolean) {
    private val shared = if (isVideo) "Movies" else "Pictures"

    /** The shared folder for it. Gallery apps show each folder in there as an album. */
    fun directory(album: String?): String {
        // A folder whose name starts with a dot is hidden from them.
        val folder = album.orEmpty().replace(Regex("[\"*/:<>?\\\\|\\p{Cntrl}]"), "_").trim(' ', '.')
        return if (folder.isEmpty()) shared else "$shared/$folder"
    }

    /** The name the library shows, with the extension of the content. */
    val name: String = run {
        val kept = file.extension.lowercase()
        val types = MimeTypeMap.getSingleton()
        val extension = if (types.getMimeTypeFromExtension(kept) == type) {
            kept
        } else {
            types.getExtensionFromMimeType(type) ?: type.substringAfter('/')
        }
        "${file.nameWithoutExtension.ifBlank { shared }}.$extension"
    }

    /** [name] with something no other file has. */
    fun uniqueName(): String =
        "${name.substringBeforeLast('.')}-${UUID.randomUUID()}.${name.substringAfterLast('.')}"

    companion object {
        /** `null` for a file that is neither, or that cannot be read. */
        fun of(file: File): SavedMedia? {
            if (!file.isFile || !file.canRead()) return null
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(file.path, bounds)
            val picture = bounds.outMimeType
            if (picture != null && bounds.outWidth > 0) return SavedMedia(file, picture, false)
            return videoType(file)?.let { SavedMedia(file, it, true) }
        }

        private fun videoType(file: File): String? {
            val metadata = MediaMetadataRetriever()
            return try {
                metadata.setDataSource(file.path)
                val hasVideo = metadata.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_VIDEO)
                val type = metadata.extractMetadata(MediaMetadataRetriever.METADATA_KEY_MIMETYPE)
                type.takeIf { hasVideo == "yes" && it?.startsWith("video/") == true }
            } catch (_: RuntimeException) {
                null
            } finally {
                metadata.release()
            }
        }
    }
}
