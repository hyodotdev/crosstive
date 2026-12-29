package io.github.hyodotdev.crosstive.barcodescanner

import android.content.Context
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.RectF
import android.os.SystemClock
import android.util.Size
import android.widget.FrameLayout
import androidx.annotation.OptIn
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.CameraState
import androidx.camera.core.ExperimentalGetImage
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.AspectRatioStrategy
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.Observer
import androidx.lifecycle.findViewTreeLifecycleOwner
import com.google.mlkit.vision.barcode.BarcodeScanner
import com.google.mlkit.vision.barcode.common.Barcode as MlKitBarcode
import com.google.mlkit.vision.common.InputImage
import io.github.hyodotdev.crosstive.Crosstive
import java.util.concurrent.ExecutionException

/**
 * The camera's picture, which fills the view and is cut off at its edges. CameraX stops the
 * camera, and with it the light, while the activity is not on screen. Everything runs on the main
 * thread; ML Kit reads on its own.
 */
class BarcodeScannerView(context: Context) :
    FrameLayout(context),
    BarcodeScannerViewSpec {
    override var events = BarcodeScannerViewEvents()

    /** What runs now. */
    private class Session(
        val provider: ProcessCameraProvider,
        val side: CameraSide,
        val preview: Preview,
        val analysis: ImageAnalysis,
        val camera: Camera
    )

    private val picture = PreviewView(context).apply {
        // A texture, which unlike a surface is cut to the corners and the opacity of its parents.
        implementationMode = PreviewView.ImplementationMode.COMPATIBLE
        scaleType = PreviewView.ScaleType.FILL_CENTER
        setBackgroundColor(Color.BLACK)
    }
    private val executor = ContextCompat.getMainExecutor(context)
    private val sightings = Sightings()

    private var props: BarcodeScannerViewProps? = null
    private var owner: LifecycleOwner? = null
    private var session: Session? = null
    private var scanner: BarcodeScanner? = null
    private var scannerFormats: List<BarcodeFormat> = emptyList()

    /** The failure the app knows of, so trying again does not repeat it. */
    private var failure: CameraFailureReason? = null

    private val lifecycleObserver = LifecycleEventObserver { _, event ->
        when (event) {
            // Also comes after the user answered the question for the camera.
            Lifecycle.Event.ON_RESUME -> apply()

            Lifecycle.Event.ON_STOP -> failure = null

            else -> Unit
        }
    }
    private val stateObserver = Observer<CameraState>(::stateChanged)
    private val streamObserver = Observer<PreviewView.StreamState> { state ->
        if (state == PreviewView.StreamState.STREAMING) streaming()
    }

    init {
        addView(picture, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    }

    override fun update(props: BarcodeScannerViewProps) {
        this.props = props
        apply()
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        val owner = findViewTreeLifecycleOwner() ?: Crosstive.currentActivity as? LifecycleOwner
        this.owner = owner
        owner?.lifecycle?.addObserver(lifecycleObserver)
        picture.previewStreamState.observeForever(streamObserver)
        apply()
    }

    override fun onDetachedFromWindow() {
        picture.previewStreamState.removeObserver(streamObserver)
        owner?.lifecycle?.removeObserver(lifecycleObserver)
        owner = null
        apply()
        super.onDetachedFromWindow()
    }

    /** Starts, changes, or stops the camera to what the props and the screen ask for. */
    private fun apply() {
        val props = props ?: return
        if (!wanted()) {
            failure = null
            return stop()
        }
        if (!context.mayUseCamera()) {
            stop()
            return fail(CameraFailureReason.PERMISSION_DENIED, "The app may not use the camera.")
        }
        if (session?.side == props.wantedSide) {
            useFormats(props.formats.orEmpty())
            return applyTorchAndZoom()
        }
        val provider = ProcessCameraProvider.getInstance(context)
        provider.addListener({ start(provider::get) }, executor)
    }

    private fun wanted(): Boolean {
        val state = owner?.lifecycle?.currentState ?: return false
        return props?.paused != true && state != Lifecycle.State.DESTROYED
    }

    private fun start(provider: () -> ProcessCameraProvider) {
        // The provider takes a moment, in which the view can pause, go, or change its camera.
        val props = props ?: return
        val owner = owner?.takeIf { wanted() } ?: return
        val side = props.wantedSide
        if (session?.side == side) return
        stop()
        try {
            val cameras = provider()
            val selector = when (side) {
                CameraSide.BACK -> CameraSelector.DEFAULT_BACK_CAMERA
                CameraSide.FRONT -> CameraSelector.DEFAULT_FRONT_CAMERA
            }
            if (!cameras.hasCamera(selector)) {
                return fail(CameraFailureReason.UNAVAILABLE, "The device has no such camera.")
            }
            // Without a `targetRotation`, `PreviewView` turns the picture with the display.
            val preview = Preview.Builder().setResolutionSelector(RESOLUTION).build()
            preview.surfaceProvider = picture.surfaceProvider
            val analysis = ImageAnalysis.Builder()
                .setResolutionSelector(RESOLUTION)
                .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                .build()
            analysis.setAnalyzer(executor, ::analyze)
            val camera = cameras.bindToLifecycle(owner, selector, preview, analysis)
            session = Session(cameras, side, preview, analysis, camera)
            useFormats(props.formats.orEmpty())
            camera.cameraInfo.cameraState.observeForever(stateObserver)
            applyTorchAndZoom()
        } catch (error: ExecutionException) {
            fail(CameraFailureReason.FAILED, (error.cause ?: error).toString())
        } catch (error: IllegalArgumentException) {
            // The device cannot run this next to what the app already runs.
            fail(CameraFailureReason.FAILED, error.message ?: error.toString())
        } catch (error: IllegalStateException) {
            fail(CameraFailureReason.FAILED, error.message ?: error.toString())
        }
    }

    /** Leaves what else the app runs with CameraX alone. */
    private fun stop() {
        scanner?.close()
        scanner = null
        val old = session ?: return
        session = null
        old.camera.cameraInfo.cameraState.removeObserver(stateObserver)
        old.analysis.clearAnalyzer()
        old.provider.unbind(old.preview, old.analysis)
    }

    private fun useFormats(formats: List<BarcodeFormat>) {
        if (scanner != null && scannerFormats == formats) return
        scanner?.close()
        scanner = scanner(formats)
        scannerFormats = formats
    }

    private fun applyTorchAndZoom() {
        val props = props ?: return
        val camera = session?.camera ?: return
        if (camera.cameraInfo.hasFlashUnit()) camera.cameraControl.enableTorch(props.torch == true)
        val zoom = props.zoom?.takeIf { it.isFinite() } ?: 1.0
        camera.cameraControl.setZoomRatio(zoom.coerceIn(1.0, camera.maxZoom()).toFloat())
    }

    private fun streaming() {
        val camera = session?.camera ?: return
        failure = null
        events.started(CameraInfo(hasTorch = camera.cameraInfo.hasFlashUnit(), maxZoom = camera.maxZoom()))
    }

    private fun stateChanged(state: CameraState) {
        // A camera that opens again has lost its light and zoom.
        if (state.type == CameraState.Type.OPEN) applyTorchAndZoom()
        val error = state.error ?: return
        val message = error.cause?.message
        when (error.code) {
            // CameraX opens it again when the other app lets go.
            CameraState.ERROR_CAMERA_IN_USE, CameraState.ERROR_MAX_CAMERAS_IN_USE ->
                fail(CameraFailureReason.BUSY, message ?: "Another app uses the camera.")

            // CameraX tries again by itself, and reports another error if that fails.
            CameraState.ERROR_OTHER_RECOVERABLE_ERROR -> Unit

            CameraState.ERROR_CAMERA_DISABLED ->
                fail(CameraFailureReason.FAILED, message ?: "The device's owner turned the camera off.")

            CameraState.ERROR_DO_NOT_DISTURB_MODE_ENABLED ->
                fail(CameraFailureReason.FAILED, message ?: "Do Not Disturb keeps the camera off.")

            else -> fail(CameraFailureReason.FAILED, message ?: "The camera failed (${error.code}).")
        }
    }

    private fun fail(reason: CameraFailureReason, message: String) {
        if (failure == reason) return
        failure = reason
        events.failed(CameraFailure(reason, message))
    }

    @OptIn(ExperimentalGetImage::class)
    private fun analyze(frame: ImageProxy) {
        val scanner = scanner
        val image = frame.image
        if (scanner == null || image == null) return frame.close()
        val toView = frame.toView()
        scanner.process(InputImage.fromMediaImage(image, frame.imageInfo.rotationDegrees))
            .addOnCompleteListener(executor) { result ->
                frame.close()
                // The view may have stopped, or changed what it looks for, meanwhile.
                if (toView != null && scanner === this.scanner && result.isSuccessful) {
                    result.result.forEach { report(it, toView) }
                }
            }
    }

    private fun report(code: MlKitBarcode, toView: Matrix) {
        val content = code.content() ?: return
        val box = RectF(code.boundingBox ?: return)
        toView.mapRect(box)
        // The camera sees more than the view shows.
        if (!box.intersects(0f, 0f, width.toFloat(), height.toFloat())) return
        if (!sightings.isNew(content, SystemClock.elapsedRealtime())) return
        val density = resources.displayMetrics.density.toDouble()
        val (format, value) = content
        val bounds = BarcodeBounds(
            x = box.left / density,
            y = box.top / density,
            width = box.width() / density,
            height = box.height() / density
        )
        events.scanned(Barcode(value, format, bounds))
    }

    /** From the upright picture ML Kit reports places in to this view, by way of the camera's sensor. */
    private fun ImageProxy.toView(): Matrix? {
        val sensorToView = picture.sensorToViewTransform ?: return null
        val bufferToSensor = Matrix()
        if (!imageInfo.sensorToBufferTransformMatrix.invert(bufferToSensor)) return null
        val uprightToView = Matrix()
        uprightToBuffer(imageInfo.rotationDegrees, width, height).let(uprightToView::set)
        uprightToView.postConcat(bufferToSensor)
        uprightToView.postConcat(sensorToView)
        return uprightToView
    }
}

private val RESOLUTION = ResolutionSelector.Builder()
    .setAspectRatioStrategy(AspectRatioStrategy.RATIO_16_9_FALLBACK_AUTO_STRATEGY)
    .setResolutionStrategy(
        // Enough for the fine lines of a long code. CameraX goes below it when it has to.
        ResolutionStrategy(Size(1920, 1080), ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER)
    )
    .build()

private val BarcodeScannerViewProps.wantedSide: CameraSide
    get() = side ?: CameraSide.BACK

private fun Camera.maxZoom(): Double = maxOf(cameraInfo.zoomState.value?.maxZoomRatio?.toDouble() ?: 1.0, 1.0)

/** Undoes the clockwise turn by [degrees] that makes a buffer of [width] by [height] upright. */
private fun uprightToBuffer(degrees: Int, width: Int, height: Int) = Matrix().apply {
    when (degrees) {
        90 -> postTranslate(-height.toFloat(), 0f)
        180 -> postTranslate(-width.toFloat(), -height.toFloat())
        270 -> postTranslate(0f, -width.toFloat())
    }
    postRotate(-degrees.toFloat())
}
