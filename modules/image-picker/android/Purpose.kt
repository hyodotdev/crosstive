package io.github.hyodotdev.crosstive.imagepicker

import android.os.Parcel
import java.io.File

/** What a screen was opened for: enough to use its result in a later process. */
internal sealed interface Purpose {
    /** At most [limit] photos or videos; `0` means no limit. [withVideo] takes a Motion Photo apart. */
    class Pick(val limit: Int, val withVideo: Boolean) : Purpose

    /** One photo, to crop to [width] by [height] next. */
    class ChooseToCrop(val width: Int, val height: Int) : Purpose

    data object Crop : Purpose

    /** The camera app writes into [file]. */
    class Capture(val file: File, val isVideo: Boolean) : Purpose

    fun write(parcel: Parcel) = when (this) {
        is Pick -> {
            parcel.writeString("pick")
            parcel.writeInt(limit)
            parcel.writeInt(if (withVideo) 1 else 0)
        }

        is ChooseToCrop -> {
            parcel.writeString("choose-to-crop")
            parcel.writeInt(width)
            parcel.writeInt(height)
        }

        Crop -> parcel.writeString("crop")

        is Capture -> {
            parcel.writeString(if (isVideo) "video" else "photo")
            parcel.writeString(file.path)
        }
    }

    companion object {
        fun read(parcel: Parcel): Purpose = when (val kind = parcel.readString()) {
            "pick" -> Pick(parcel.readInt(), parcel.readInt() == 1)
            "choose-to-crop" -> ChooseToCrop(parcel.readInt(), parcel.readInt())
            "crop" -> Crop
            "photo", "video" -> Capture(File(checkNotNull(parcel.readString())), kind == "video")
            else -> error("Unknown purpose $kind.")
        }
    }
}
