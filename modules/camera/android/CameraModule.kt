package io.github.hyodotdev.crosstive.camera

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.lifecycle.awaitInstance
import io.github.hyodotdev.crosstive.CallOrder
import io.github.hyodotdev.crosstive.Crosstive
import io.github.hyodotdev.crosstive.PermissionAccess
import io.github.hyodotdev.crosstive.Stops
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the Camera module. */
class CameraModule : CameraSpec {
    private val context: Context
        get() = Crosstive.applicationContext

    /** The calls of [stopRecording], for a [record] that still begins. */
    private val stops = Stops()

    override suspend fun cameras(): List<CameraDevice> {
        if (!context.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)) return emptyList()
        val devices = ProcessCameraProvider.awaitInstance(context).availableCameraInfos.map { camera ->
            CameraDevice(id = camera.id, name = camera.side.label, side = camera.side)
        }
        return devices.sortedBy { it.side.ordinal }
    }

    override suspend fun requestPermission(): CameraPermission = ask(Manifest.permission.CAMERA)

    override suspend fun permission(): CameraPermission = access(Manifest.permission.CAMERA)

    override suspend fun requestMicrophonePermission(): CameraPermission =
        ask(Manifest.permission.RECORD_AUDIO)

    override suspend fun microphonePermission(): CameraPermission = access(Manifest.permission.RECORD_AUDIO)

    override suspend fun takePhoto(options: PhotoOptions?): Photo = withContext(Dispatchers.Main) {
        running().takePhoto(options)
    }

    override suspend fun record(options: RecordOptions?): Recording {
        val call = CallOrder.current()
        return withContext(Dispatchers.Main) {
            val view = running()
            if (options?.muted != true && !context.allows(Manifest.permission.RECORD_AUDIO)) {
                throw CameraError.PermissionDenied()
            }
            if (stops.cameAfter(call)) throw CameraError.Failed("The recording was stopped before it began.")
            view.record(options)
        }
    }

    override fun stopRecording() {
        stops.add()
        onView { it.stopRecording() }
    }

    override fun pauseRecording() = onView { it.pauseRecording() }

    override fun resumeRecording() = onView { it.resumeRecording() }

    override fun focus(x: Double, y: Double) = onView { it.focus(x, y) }

    private fun running(): CameraView =
        CameraView.current?.takeIf { it.isRunning } ?: throw CameraError.NotRunning()

    private fun onView(act: (CameraView) -> Unit) {
        Crosstive.scope.launch(Dispatchers.Main) { CameraView.current?.let(act) }
    }

    private suspend fun ask(permission: String): CameraPermission {
        if (!context.allows(permission)) {
            if (!Crosstive.canAskPermissions) throw CameraError.Busy()
            Crosstive.requestPermissions(permission)
        }
        return access(permission)
    }

    private fun access(permission: String): CameraPermission = when (Crosstive.permissionAccess(permission)) {
        PermissionAccess.GRANTED -> CameraPermission.GRANTED
        PermissionAccess.DENIED -> CameraPermission.DENIED
        PermissionAccess.NOT_ASKED -> CameraPermission.NOT_ASKED
    }
}

internal fun Context.allows(permission: String): Boolean =
    checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

private val CameraSide.label: String
    get() = when (this) {
        CameraSide.BACK -> "Back camera"
        CameraSide.FRONT -> "Front camera"
        CameraSide.EXTERNAL -> "External camera"
    }
