package io.github.hyodotdev.crosstive.barcodescanner

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Rect
import android.net.Uri
import com.google.mlkit.vision.barcode.common.Barcode as MlKitBarcode
import com.google.mlkit.vision.common.InputImage
import io.github.hyodotdev.crosstive.Crosstive
import io.github.hyodotdev.crosstive.PermissionAccess
import kotlin.coroutines.resume
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the BarcodeScanner module. */
class BarcodeScannerModule : BarcodeScannerSpec {
    private val context: Context
        get() = Crosstive.applicationContext

    override suspend fun isAvailable(): Boolean =
        context.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)

    override suspend fun requestPermission(): CameraPermission {
        if (!context.mayUseCamera()) {
            if (!Crosstive.canAskPermissions) throw BarcodeScannerError.Busy()
            Crosstive.requestPermissions(Manifest.permission.CAMERA)
        }
        return permission()
    }

    override suspend fun permission(): CameraPermission =
        when (Crosstive.permissionAccess(Manifest.permission.CAMERA)) {
            PermissionAccess.GRANTED -> CameraPermission.GRANTED
            PermissionAccess.DENIED -> CameraPermission.DENIED
            PermissionAccess.NOT_ASKED -> CameraPermission.NOT_ASKED
        }

    override suspend fun read(uri: String, formats: List<BarcodeFormat>?): List<Barcode> {
        val picture = withContext(Dispatchers.IO) { Picture.open(context, Uri.parse(uri)) }
        val input = picture.input() ?: return emptyList()
        return find(input, formats.orEmpty()).mapNotNull { code ->
            val (format, value) = code.content() ?: return@mapNotNull null
            val box = code.boundingBox ?: Rect()
            Barcode(
                value = value,
                format = format,
                bounds = BarcodeBounds(
                    x = box.left * picture.scale,
                    y = box.top * picture.scale,
                    width = box.width() * picture.scale,
                    height = box.height() * picture.scale
                )
            )
        }
    }

    private suspend fun find(input: InputImage, formats: List<BarcodeFormat>): List<MlKitBarcode> {
        val scanner = scanner(formats)
        val result = suspendCancellableCoroutine { continuation ->
            scanner.process(input).addOnCompleteListener {
                scanner.close()
                continuation.resume(it)
            }
        }
        result.exception?.let { throw BarcodeScannerError.Failed(it.message ?: it.toString()) }
        return result.result
    }
}

internal fun Context.mayUseCamera(): Boolean =
    checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
