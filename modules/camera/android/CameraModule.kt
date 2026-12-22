package io.github.hyodotdev.crosstive.camera

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.lifecycle.awaitInstance
import io.github.hyodotdev.crosstive.Crosstive
import io.github.hyodotdev.crosstive.PermissionAccess
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the Camera module. */
class CameraModule : CameraSpec {
    private val context: Context
        get() = Crosstive.applicationContext

    override suspend fun cameras(): List<CameraDevice> {
        if (!context.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)) return emptyList()
        val devices = ProcessCameraProvider.awaitInstance(context).availableCameraInfos.map { camera ->
            CameraDevice(id = camera.id, name = camera.side.label, side = camera.side)
        }
        return devices.sortedBy { it.side.ordinal }
    }

    override suspend fun requestPermission(): CameraAccess = ask(Manifest.permission.CAMERA)

    override suspend fun permission(): CameraAccess = access(Manifest.permission.CAMERA)

    override suspend fun requestMicrophonePermission(): CameraAccess = ask(Manifest.permission.RECORD_AUDIO)

    override suspend fun microphonePermission(): CameraAccess = access(Manifest.permission.RECORD_AUDIO)

    override suspend fun takePhoto(options: PhotoOptions?): Photo = withContext(Dispatchers.Main) {
        running().takePhoto(options)
    }

    override suspend fun record(options: RecordOptions?): Recording = withContext(Dispatchers.Main) {
        val view = running()
        if (options?.muted != true && !context.allows(Manifest.permission.RECORD_AUDIO)) {
            throw CameraError.PermissionDenied()
        }
        view.record(options)
    }

    override fun stopRecording() = onView { it.stopRecording() }

    override fun pauseRecording() = onView { it.pauseRecording() }

    override fun resumeRecording() = onView { it.resumeRecording() }

    override fun focus(x: Double, y: Double) = onView { it.focus(x, y) }

    private fun running(): CameraView =
        CameraView.current?.takeIf { it.isRunning } ?: throw CameraError.NotRunning()

    private fun onView(act: (CameraView) -> Unit) {
        Crosstive.scope.launch(Dispatchers.Main) { CameraView.current?.let(act) }
    }

    private suspend fun ask(permission: String): CameraAccess {
        if (!context.allows(permission)) {
            if (!Crosstive.canAskPermissions) throw CameraError.Busy()
            Crosstive.requestPermissions(permission)
        }
        return access(permission)
    }

    private fun access(permission: String): CameraAccess = when (Crosstive.permissionAccess(permission)) {
        PermissionAccess.GRANTED -> CameraAccess.GRANTED
        PermissionAccess.DENIED -> CameraAccess.DENIED
        PermissionAccess.NOT_ASKED -> CameraAccess.NOT_ASKED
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
