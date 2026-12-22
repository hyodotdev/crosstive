package io.github.hyodotdev.crosstive.camera

import androidx.annotation.OptIn
import androidx.camera.camera2.interop.Camera2CameraInfo
import androidx.camera.camera2.interop.ExperimentalCamera2Interop
import androidx.camera.core.CameraInfo as DeviceInfo
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageCapture
import androidx.camera.video.FallbackStrategy
import androidx.camera.video.Quality
import androidx.camera.video.QualitySelector

/** The system's name of the camera, which lasts across starts. */
internal val DeviceInfo.id: String
    @OptIn(ExperimentalCamera2Interop::class)
    get() = Camera2CameraInfo.from(this).cameraId

internal val DeviceInfo.side: CameraSide
    get() = when (lensFacing) {
        CameraSelector.LENS_FACING_BACK -> CameraSide.BACK
        CameraSelector.LENS_FACING_FRONT -> CameraSide.FRONT
        else -> CameraSide.EXTERNAL
    }

/** The camera with this [id], or the first one of the [side]. */
internal fun selector(side: CameraSide, id: String?): CameraSelector =
    CameraSelector.Builder().addCameraFilter { cameras ->
        val match = cameras.find { if (id == null) it.side == side else it.id == id }
        // CameraX changes the list it gets.
        listOfNotNull(match).toMutableList()
    }.build()

internal val FlashMode.value: Int
    get() = when (this) {
        FlashMode.OFF -> ImageCapture.FLASH_MODE_OFF
        FlashMode.ON -> ImageCapture.FLASH_MODE_ON
        FlashMode.AUTO -> ImageCapture.FLASH_MODE_AUTO
    }

/** This size, or the next smaller one of a camera that lacks it. */
internal val VideoQuality.selector: QualitySelector
    get() {
        val quality = when (this) {
            VideoQuality.SD -> Quality.SD
            VideoQuality.HD -> Quality.HD
            VideoQuality.FHD -> Quality.FHD
            VideoQuality.UHD -> Quality.UHD
        }
        return QualitySelector.from(quality, FallbackStrategy.lowerQualityOrHigherThan(quality))
    }
