package io.github.hyodotdev.crosstive.imagepicker

import androidx.exifinterface.media.ExifInterface
import java.io.File
import java.io.RandomAccessFile
import org.xmlpull.v1.XmlPullParser
import org.xmlpull.v1.XmlPullParserException
import org.xmlpull.v1.XmlPullParserFactory

/** A photo with a video behind it in one file. The XMP of the photo tells how long the video is. */
internal object MotionPhoto {
    /** Copies the video in [photo] to [target]. Returns `false` when there is none. */
    fun copyVideo(photo: File, target: File): Boolean {
        val xmp = ExifInterface(photo).getAttributeBytes(ExifInterface.TAG_XMP) ?: return false
        val length = try {
            videoLength(xmp.decodeToString())
        } catch (_: XmlPullParserException) {
            null
        }
        if (length == null || length !in 8..<photo.length()) return false
        RandomAccessFile(photo, "r").use { file ->
            file.seek(file.length() - length)
            val head = ByteArray(8)
            file.readFully(head)
            // Every MP4 begins so. An app that edited the photo may have cut the video off.
            if (head.decodeToString(4, 8) != "ftyp") return false
            target.outputStream().use { output ->
                output.write(head)
                val buffer = ByteArray(64 * 1024)
                while (true) {
                    val count = file.read(buffer)
                    if (count < 0) break
                    output.write(buffer, 0, count)
                }
            }
        }
        return true
    }

    /** How far from the end of the file the video begins. */
    private fun videoLength(xmp: String): Long? {
        val parser = XmlPullParserFactory.newInstance().newPullParser()
        // Some packets end with zeros.
        parser.setInput(xmp.trimEnd('\u0000').reader())
        var length: Long? = null
        while (parser.next() != XmlPullParser.END_DOCUMENT) {
            if (parser.eventType != XmlPullParser.START_TAG) continue
            val values = (0..<parser.attributeCount).associate {
                parser.getAttributeName(it).substringAfter(':') to parser.getAttributeValue(it)
            }
            // What phones wrote before the format had a list of its parts.
            values["MicroVideoOffset"]?.toLongOrNull()?.let { return it }
            if (values["Semantic"] == "MotionPhoto" || length != null) {
                val own = values["Length"]?.toLongOrNull() ?: 0
                length = (length ?: 0) + own + (values["Padding"]?.toLongOrNull() ?: 0)
            }
        }
        return length
    }
}
