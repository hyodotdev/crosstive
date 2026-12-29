package io.github.hyodotdev.crosstive.imagepicker

import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.MediaStore
import androidx.activity.result.contract.ActivityResultContracts
import kotlin.math.ceil

/** Takes a photo into a content URI. */
internal class CapturePhoto(private val options: CaptureOptions) : ActivityResultContracts.TakePicture() {
    override fun createIntent(context: Context, input: Uri): Intent =
        super.createIntent(context, input).into(input, options)
}

/** Records a video into a content URI. */
internal class CaptureVideo(private val options: CaptureOptions) : ActivityResultContracts.CaptureVideo() {
    override fun createIntent(context: Context, input: Uri): Intent {
        val intent = super.createIntent(context, input).into(input, options)
        // The best the camera app has; without it some record for messages.
        intent.putExtra(MediaStore.EXTRA_VIDEO_QUALITY, 1)
        options.maxDurationMs?.takeIf { it > 0 }?.let {
            intent.putExtra(MediaStore.EXTRA_DURATION_LIMIT, ceil(it / 1000).toInt())
        }
        return intent
    }
}

/** Lets the camera app write [target], and asks for the front camera. */
private fun Intent.into(target: Uri, options: CaptureOptions): Intent = apply {
    clipData = ClipData.newRawUri("", target)
    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
    if (options.side == CameraSide.FRONT) {
        // Android has no extra for this. These are the ones camera apps read.
        putExtra("android.intent.extras.CAMERA_FACING", 1)
        putExtra("android.intent.extras.LENS_FACING_FRONT", 1)
        putExtra("android.intent.extra.USE_FRONT_CAMERA", true)
    }
}
