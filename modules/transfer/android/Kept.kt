package io.github.hyodotdev.crosstive.transfer

import java.io.File
import java.security.MessageDigest
import okhttp3.Response

/**
 * What arrived of [url] for [destination]. It stays in [directory], which is
 * in the caches, until a download with `resume` has the whole file.
 */
internal class Kept(private val directory: File, url: String, destination: String) {
    private val name = MessageDigest.getInstance("SHA-256")
        .digest("$url\n$destination".toByteArray())
        .joinToString("") { "%02x".format(it) }
    val part = File(directory, name)

    /** Holds the header that tells whether the server still has the same file. */
    private val versionFile = File(directory, "$name.version")

    /** What a request for the rest needs: where it starts, and the version of the file. */
    class State(val size: Long, val version: String)

    /** `null` when nothing can go on. */
    fun state(): State? {
        val version = if (versionFile.isFile) versionFile.readText() else ""
        return if (part.length() > 0 && version.isNotEmpty()) State(part.length(), version) else null
    }

    /** Makes an empty part for a new file. */
    fun begin(version: String) {
        remove()
        directory.mkdirs()
        // The part last, so it never goes with the version of another file.
        versionFile.writeText(version)
        part.writeBytes(ByteArray(0))
    }

    fun remove() {
        part.delete()
        versionFile.delete()
    }

    override fun equals(other: Any?) = other is Kept && other.part == part

    override fun hashCode() = part.hashCode()
}

/** The `ETag` of an answer, or else its date. `null` when neither can tell files apart. */
internal fun Response.version(): String? =
    header("ETag")?.takeIf { it.startsWith('"') } ?: header("Last-Modified")

/** The size of the whole file when this is its rest, from the end of [kept] on. */
internal fun Response.wholeSize(kept: Kept.State): Long? {
    val version = header(if (kept.version.startsWith('"')) "ETag" else "Last-Modified")
    val range = header("Content-Range") ?: return null
    val whole = range.substringAfterLast('/').toLongOrNull() ?: return null
    val isRest = code == 206 && !isEncoded() && (version == null || version == kept.version) &&
        range == "bytes ${kept.size}-${whole - 1}/$whole"
    return whole.takeIf { isRest }
}

/** Whether the body is compressed, so a part of it cannot go on. */
internal fun Response.isEncoded() = header("Content-Encoding")?.equals("identity", ignoreCase = true) == false
