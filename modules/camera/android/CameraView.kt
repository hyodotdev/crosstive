package io.github.hyodotdev.crosstive.camera

import android.content.Context
import android.graphics.Color
import android.media.MediaActionSound
import android.os.Build
import android.view.OrientationEventListener
import android.view.Surface
import android.widget.FrameLayout
import androidx.camera.core.Camera
import androidx.camera.core.CameraState
import androidx.camera.core.FocusMeteringAction
import androidx.camera.core.ImageCapture
import androidx.camera.core.ImageCaptureException
import androidx.camera.core.MirrorMode
import androidx.camera.core.Preview
import androidx.camera.core.UseCase
import androidx.camera.core.resolutionselector.AspectRatioStrategy
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.video.FileOutputOptions
import androidx.camera.video.Recorder
import androidx.camera.video.Recording as ActiveRecording
import androidx.camera.video.VideoCapture
import androidx.camera.video.VideoRecordEvent
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.Observer
import androidx.lifecycle.findViewTreeLifecycleOwner
import io.github.hyodotdev.crosstive.Crosstive
import java.io.File
import java.util.concurrent.ExecutionException
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext

/** What the camera is bound for. A change of anything else needs no new binding. */
private data class Setup(
    val side: CameraSide,
    val cameraId: String?,
    val mode: CameraMode,
    /** None for photos, which do not use it. */
    val quality: VideoQuality?,
    val photoQuality: Int,
    /** Only a video is mirrored when it is bound. */
    val mirrored: Boolean
)

/**
 * The camera's picture, which fills the view and is cut off at its edges. CameraX stops the
 * camera, and with it the light, while the activity is not on screen. Everything runs on the main
 * thread.
 */
class CameraView(context: Context) :
    FrameLayout(context),
    CameraViewSpec {
    override var events = CameraViewEvents()

    /** What runs now. */
    private class Session(
        val provider: ProcessCameraProvider,
        val setup: Setup,
        val preview: Preview,
        val photos: ImageCapture,
        val videos: VideoCapture<Recorder>?,
        val camera: Camera
    ) {
        val useCases: Array<UseCase> = listOfNotNull(preview, photos, videos).toTypedArray()
    }

    private val picture = PreviewView(context).apply {
        // A texture, which unlike a surface is cut to the corners and the opacity of its parents.
        implementationMode = PreviewView.ImplementationMode.COMPATIBLE
        setBackgroundColor(Color.BLACK)
    }
    private val executor = ContextCompat.getMainExecutor(context)

    private var props: CameraViewProps? = null
    private var owner: LifecycleOwner? = null
    private var session: Session? = null
    private var recording: ActiveRecording? = null
    private var takesPhoto = false

    /** Whether the camera shows its picture. */
    var isRunning = false
        private set

    /** The failure the app knows of, so trying again does not repeat it. */
    private var failure: CameraFailureReason? = null

    private val lifecycleObserver = LifecycleEventObserver { _, event ->
        when (event) {
            // Also comes after the user answered the question for the camera.
            Lifecycle.Event.ON_RESUME -> apply()

            Lifecycle.Event.ON_STOP -> {
                failure = null
                isRunning = false
            }

            else -> Unit
        }
    }
    private val stateObserver = Observer<CameraState>(::stateChanged)
    private val streamObserver = Observer<PreviewView.StreamState> { state ->
        isRunning = state == PreviewView.StreamState.STREAMING && session != null
        if (isRunning) streaming()
    }

    /** Photos and videos are upright as the device is held, also when the app does not turn. */
    private val orientation = object : OrientationEventListener(context) {
        override fun onOrientationChanged(degrees: Int) {
            if (degrees == ORIENTATION_UNKNOWN) return
            rotation = when (degrees) {
                in 45..134 -> Surface.ROTATION_270
                in 135..224 -> Surface.ROTATION_180
                in 225..314 -> Surface.ROTATION_90
                else -> Surface.ROTATION_0
            }
            session?.let(::turn)
        }
    }

    /** How the device is held, once it told. */
    private var rotation: Int? = null

    private fun turn(session: Session) {
        val rotation = rotation ?: return
        session.photos.targetRotation = rotation
        session.videos?.targetRotation = rotation
    }

    init {
        addView(picture, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    }

    override fun update(props: CameraViewProps) {
        this.props = props
        picture.scaleType = when (props.contentFit) {
            PreviewFit.CONTAIN -> PreviewView.ScaleType.FIT_CENTER
            PreviewFit.COVER, null -> PreviewView.ScaleType.FILL_CENTER
        }
        apply()
    }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        val owner = findViewTreeLifecycleOwner() ?: Crosstive.currentActivity as? LifecycleOwner
        this.owner = owner
        owner?.lifecycle?.addObserver(lifecycleObserver)
        picture.previewStreamState.observeForever(streamObserver)
        orientation.enable()
        apply()
    }

    override fun onDetachedFromWindow() {
        if (current === this) current = null
        orientation.disable()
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
        current = this
        if (!context.allows(android.Manifest.permission.CAMERA)) {
            stop()
            return fail(CameraFailureReason.PERMISSION_DENIED, "The app may not use the camera.")
        }
        // A recording keeps its camera; the change follows when it ends.
        if (session?.setup == props.setup || recording != null) return adjust()
        val provider = ProcessCameraProvider.getInstance(context)
        provider.addListener({ start(provider::get) }, executor)
    }

    private fun wanted(): Boolean {
        val state = owner?.lifecycle?.currentState ?: return false
        return props?.paused != true && state != Lifecycle.State.DESTROYED
    }

    private fun start(provider: () -> ProcessCameraProvider) {
        // The provider takes a moment, in which the view can pause, go, change its camera, or record.
        val setup = props?.setup ?: return
        val owner = owner?.takeIf { wanted() } ?: return
        if (session?.setup == setup || recording != null) return
        stop()
        try {
            val cameras = provider()
            val selector = selector(setup.side, setup.cameraId)
            if (!cameras.hasCamera(selector)) {
                return fail(CameraFailureReason.UNAVAILABLE, "The device has no such camera.")
            }
            // Without a `targetRotation`, `PreviewView` turns the picture with the display.
            val preview = Preview.Builder().setResolutionSelector(setup.mode.shape).build()
            preview.surfaceProvider = picture.surfaceProvider
            val photos = ImageCapture.Builder()
                .setResolutionSelector(setup.mode.shape)
                .setJpegQuality(setup.photoQuality)
                .build()
            val videos = setup.quality?.let { videos(it, setup.mirrored) }
            val useCases = listOfNotNull(preview, photos, videos).toTypedArray()
            val camera = cameras.bindToLifecycle(owner, selector, *useCases)
            // The device tells only when it turns, which can have been before.
            session = Session(cameras, setup, preview, photos, videos, camera).also(::turn)
            camera.cameraInfo.cameraState.observeForever(stateObserver)
            adjust()
        } catch (error: ExecutionException) {
            fail(CameraFailureReason.FAILED, (error.cause ?: error).toString())
        } catch (error: IllegalArgumentException) {
            // The device cannot run this next to what the app already runs.
            fail(CameraFailureReason.FAILED, error.message ?: error.toString())
        } catch (error: IllegalStateException) {
            fail(CameraFailureReason.FAILED, error.message ?: error.toString())
        }
    }

    private fun videos(quality: VideoQuality, mirrored: Boolean): VideoCapture<Recorder> {
        val recorder = Recorder.Builder().setQualitySelector(quality.selector).build()
        val mirror = if (mirrored) MirrorMode.MIRROR_MODE_ON_FRONT_ONLY else MirrorMode.MIRROR_MODE_OFF
        return VideoCapture.Builder(recorder).setMirrorMode(mirror).build()
    }

    /** Leaves what else the app runs with CameraX alone. A recording ends with what it has. */
    private fun stop() {
        isRunning = false
        val old = session ?: return
        session = null
        old.camera.cameraInfo.cameraState.removeObserver(stateObserver)
        old.provider.unbind(*old.useCases)
    }

    private fun adjust() {
        val props = props ?: return
        val session = session ?: return
        val camera = session.camera
        session.photos.flashMode = (props.flash ?: FlashMode.OFF).value
        if (camera.cameraInfo.hasFlashUnit()) camera.cameraControl.enableTorch(props.torch == true)
        val zoom = props.zoom?.takeIf { it.isFinite() } ?: 1.0
        camera.cameraControl.setZoomRatio(zoom.coerceIn(camera.minZoom, camera.maxZoom).toFloat())
        val exposure = camera.cameraInfo.exposureState
        if (exposure.isExposureCompensationSupported) {
            val steps =
                (props.exposure?.takeIf { it.isFinite() } ?: 0.0) /
                    exposure.exposureCompensationStep.toDouble()
            val range = exposure.exposureCompensationRange
            camera.cameraControl.setExposureCompensationIndex(
                steps.roundToInt().coerceIn(range.lower, range.upper)
            )
        }
    }

    private fun streaming() {
        val camera = session?.camera ?: return
        failure = null
        events.started(
            CameraInfo(
                hasTorch = camera.cameraInfo.hasFlashUnit(),
                minZoom = camera.minZoom,
                maxZoom = camera.maxZoom
            )
        )
    }

    private fun stateChanged(state: CameraState) {
        // A camera that opens again has lost its light and zoom.
        if (state.type == CameraState.Type.OPEN) adjust()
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

    // What the module asks for.

    fun focus(x: Double, y: Double) {
        val camera = session?.camera ?: return
        val density = resources.displayMetrics.density
        val point = picture.meteringPointFactory.createPoint((x * density).toFloat(), (y * density).toFloat())
        camera.cameraControl.startFocusAndMetering(FocusMeteringAction.Builder(point).build())
    }

    suspend fun takePhoto(options: PhotoOptions?): Photo {
        val session = session ?: throw CameraError.NotRunning()
        if (takesPhoto) throw CameraError.Busy()
        takesPhoto = true
        try {
            val file = newCapture("jpg")
            val metadata = ImageCapture.Metadata().apply {
                isReversedHorizontal =
                    props?.mirrored == true && session.camera.cameraInfo.side == CameraSide.FRONT
            }
            val output = ImageCapture.OutputFileOptions.Builder(file).setMetadata(metadata).build()
            if (options?.sound != false || mustPlaySound()) SOUNDS.play(MediaActionSound.SHUTTER_CLICK)
            suspendCancellableCoroutine { continuation ->
                session.photos.takePicture(
                    output,
                    executor,
                    object : ImageCapture.OnImageSavedCallback {
                        override fun onImageSaved(results: ImageCapture.OutputFileResults) =
                            continuation.resume(Unit)

                        override fun onError(error: ImageCaptureException) {
                            file.delete()
                            continuation.resumeWithException(error.toCameraError())
                        }
                    }
                )
            }
            return withContext(Dispatchers.IO) { file.photo() }
        } finally {
            takesPhoto = false
        }
    }

    suspend fun record(options: RecordOptions?): Recording {
        val session = session ?: throw CameraError.NotRunning()
        val videos = session.videos ?: throw CameraError.WrongMode()
        if (recording != null) throw CameraError.Busy()
        val file = newCapture("mp4")
        val output = FileOutputOptions.Builder(file).apply {
            options?.maxDurationMs?.takeIf { it.isFinite() && it > 0 }?.let {
                // 0 means no limit.
                setDurationLimitMillis(it.toLong().coerceAtLeast(1))
            }
            options?.maxBytes?.takeIf { it.isFinite() && it > 0 }?.let { setFileSizeLimit(it.toLong()) }
        }.build()
        var pending = videos.output.prepareRecording(context, output)
        try {
            // The module has asked whether the app may.
            if (options?.muted != true) pending = pending.withAudioEnabled()
        } catch (error: SecurityException) {
            throw CameraError.PermissionDenied()
        }
        val end = suspendCancellableCoroutine { continuation ->
            recording = pending.start(executor) { event ->
                if (event is VideoRecordEvent.Finalize) continuation.resume(event)
            }
        }
        recording = null
        // Makes the change that waited.
        apply()
        // A disk that was full from the start leaves the file empty.
        if (end.error !in ENDS_WITH_A_FILE || file.length() == 0L) {
            file.delete()
            throw CameraError.Failed(end.cause?.message ?: "The recording failed (${end.error}).")
        }
        val durationMs = end.recordingStats.recordedDurationNanos / 1e6
        return Recording(uri = "file://${file.path}", durationMs = durationMs)
    }

    fun stopRecording() {
        recording?.stop()
    }

    fun pauseRecording() {
        recording?.pause()
    }

    fun resumeRecording() {
        recording?.resume()
    }

    private fun newCapture(type: String): File = File.createTempFile("camera-", ".$type", context.cacheDir)

    companion object {
        /** The view the module acts on: the one that started last. */
        var current: CameraView? = null
            private set
    }
}

private val SOUNDS by lazy { MediaActionSound() }

private val ENDS_WITH_A_FILE = setOf(
    VideoRecordEvent.Finalize.ERROR_NONE,
    VideoRecordEvent.Finalize.ERROR_DURATION_LIMIT_REACHED,
    VideoRecordEvent.Finalize.ERROR_FILE_SIZE_LIMIT_REACHED,
    VideoRecordEvent.Finalize.ERROR_INSUFFICIENT_STORAGE,
    VideoRecordEvent.Finalize.ERROR_SOURCE_INACTIVE
)

/** Some countries ask for the sound; Android tells since version 13. */
private fun mustPlaySound(): Boolean =
    Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && MediaActionSound.mustPlayShutterSound()

/** A camera's own shape for photos, and that of a video. */
private val CameraMode.shape: ResolutionSelector
    get() = ResolutionSelector.Builder().setAspectRatioStrategy(
        when (this) {
            CameraMode.PHOTO -> AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY
            CameraMode.VIDEO -> AspectRatioStrategy.RATIO_16_9_FALLBACK_AUTO_STRATEGY
        }
    ).build()

private val CameraViewProps.setup: Setup
    get() {
        val mode = mode ?: CameraMode.PHOTO
        return Setup(
            side = side ?: CameraSide.BACK,
            cameraId = cameraId,
            mode = mode,
            quality = if (mode == CameraMode.VIDEO) videoQuality ?: VideoQuality.FHD else null,
            photoQuality = ((photoQuality?.takeIf { it.isFinite() } ?: 0.9) * 100).roundToInt().coerceIn(
                1,
                100
            ),
            mirrored = mode == CameraMode.VIDEO && mirrored == true
        )
    }

private val Camera.minZoom: Double
    get() = cameraInfo.zoomState.value?.minZoomRatio?.toDouble() ?: 1.0

private val Camera.maxZoom: Double
    get() = maxOf(cameraInfo.zoomState.value?.maxZoomRatio?.toDouble() ?: 1.0, 1.0)
