package io.github.hyodotdev.crosstive.camera

import android.graphics.BitmapFactory
import androidx.camera.core.ImageCapture
import androidx.camera.core.ImageCaptureException
import androidx.exifinterface.media.ExifInterface
import java.io.File

/** The photo with its size as it is seen: the camera keeps a turn in the EXIF data. */
internal fun File.photo(): Photo {
    val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(path, size)
    val turned = ExifInterface(this).rotationDegrees % 180 != 0
    return Photo(
        uri = "file://$path",
        width = (if (turned) size.outHeight else size.outWidth).toUInt(),
        height = (if (turned) size.outWidth else size.outHeight).toUInt()
    )
}

internal fun ImageCaptureException.toCameraError(): CameraError = when (imageCaptureError) {
    // The camera closed meanwhile.
    ImageCapture.ERROR_CAMERA_CLOSED, ImageCapture.ERROR_INVALID_CAMERA -> CameraError.NotRunning()

    else -> CameraError.Failed(message ?: toString())
}
