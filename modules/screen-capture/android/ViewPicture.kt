package io.github.hyodotdev.crosstive.screencapture

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.HardwareRenderer
import android.graphics.PixelFormat
import android.graphics.RenderNode
import android.hardware.HardwareBuffer
import android.media.ImageReader
import android.os.Build
import android.view.View
import android.view.inspector.WindowInspector
import androidx.annotation.RequiresApi
import com.facebook.react.uimanager.util.ReactFindViewUtil
import io.github.hyodotdev.crosstive.Crosstive

/** Draws views of the app into pictures. */
internal object ViewPicture {
    /** The longest side the graphics processor of every device draws. */
    private const val LONGEST_SIDE = 4096

    /** The view React Native gave the name `nativeID`, or the app's window without one. Main thread. */
    fun draw(name: String?): Bitmap {
        val window = Crosstive.currentActivity?.window?.decorView ?: throw ScreenCaptureError.Busy()
        val view = if (name == null) window else find(name, window) ?: throw ScreenCaptureError.NotFound()
        if (view.width < 1 || view.height < 1) throw ScreenCaptureError.Failed("The view has no size.")
        try {
            val drawn = if (
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q &&
                maxOf(view.width, view.height) <= LONGEST_SIDE
            ) {
                drawWithRenderer(view)
            } else {
                null
            }
            return drawn ?: Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
                .also { view.draw(Canvas(it)) }
        } catch (_: OutOfMemoryError) {
            throw ScreenCaptureError.Failed("There is not enough memory for the picture.")
        } catch (error: IllegalArgumentException) {
            // A software canvas cannot draw a picture that lives in graphics memory.
            throw ScreenCaptureError.Failed(error.toString())
        } catch (error: IllegalStateException) {
            // What Android 8 throws for it.
            throw ScreenCaptureError.Failed(error.toString())
        }
    }

    /** The view on top wins when two have the name. */
    private fun find(name: String, window: View?): View? {
        // A React Native `Modal` is a window of its own.
        val windows = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            WindowInspector.getGlobalWindowViews()
        } else {
            listOfNotNull(window)
        }
        return windows.asReversed().firstNotNullOfOrNull { ReactFindViewUtil.findView(it, name) }
    }

    /** What the graphics processor draws, which also has shadows, or `null` when it gave nothing. */
    @RequiresApi(Build.VERSION_CODES.Q)
    private fun drawWithRenderer(view: View): Bitmap? {
        val node = RenderNode("crosstive-capture")
        node.setPosition(0, 0, view.width, view.height)
        view.draw(node.beginRecording())
        node.endRecording()
        val usage = HardwareBuffer.USAGE_GPU_SAMPLED_IMAGE or HardwareBuffer.USAGE_GPU_COLOR_OUTPUT
        val renderer = HardwareRenderer()
        try {
            ImageReader.newInstance(view.width, view.height, PixelFormat.RGBA_8888, 1, usage).use { reader ->
                renderer.setSurface(reader.surface)
                renderer.isOpaque = false
                renderer.setContentRoot(node)
                renderer.createRenderRequest().setWaitForPresent(true).syncAndDraw()
                return reader.acquireNextImage()?.use { image ->
                    image.hardwareBuffer?.use { buffer ->
                        Bitmap.wrapHardwareBuffer(buffer, null)?.copy(Bitmap.Config.ARGB_8888, false)
                    }
                }
            }
        } finally {
            renderer.destroy()
        }
    }

    /** The picture over white where it is transparent, which a JPEG cannot be. */
    fun onWhite(picture: Bitmap): Bitmap {
        val result = Bitmap.createBitmap(picture.width, picture.height, Bitmap.Config.ARGB_8888)
        Canvas(result).run {
            drawColor(Color.WHITE)
            drawBitmap(picture, 0f, 0f, null)
        }
        return result
    }
}
