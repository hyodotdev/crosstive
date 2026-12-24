package io.github.hyodotdev.crosstive.webviews

import android.Manifest
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.provider.MediaStore
import android.view.View
import android.view.ViewGroup
import android.webkit.GeolocationPermissions
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebChromeClient.FileChooserParams
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult
import androidx.core.content.FileProvider
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import io.github.hyodotdev.crosstive.Crosstive
import java.io.File
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** Whether the app's manifest declares [permission]. */
private fun isDeclared(permission: String): Boolean = Crosstive.applicationContext.run {
    packageManager.getPackageInfo(packageName, PackageManager.GET_PERMISSIONS)
        .requestedPermissions.orEmpty().contains(permission)
}

private fun isGranted(permission: String) =
    Crosstive.applicationContext.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

/** Answers a page that asks for the camera, the microphone, or the location. */
internal class PagePermissions(private val allows: () -> List<WebPermission>) {
    fun answer(request: PermissionRequest) {
        val wanted = request.resources.mapNotNull { resource ->
            when (resource) {
                PermissionRequest.RESOURCE_VIDEO_CAPTURE ->
                    Triple(resource, WebPermission.CAMERA, Manifest.permission.CAMERA)

                PermissionRequest.RESOURCE_AUDIO_CAPTURE ->
                    Triple(resource, WebPermission.MICROPHONE, Manifest.permission.RECORD_AUDIO)

                else -> null
            }
        }.filter { (_, kind, permission) -> kind in allows() && isDeclared(permission) }
        if (wanted.isEmpty()) return request.deny()
        Crosstive.scope.launch {
            Crosstive.requestPermissions(*wanted.map { it.third }.toTypedArray())
            val granted = wanted.filter { (_, _, permission) -> isGranted(permission) }.map { it.first }
            withContext(Dispatchers.Main) {
                if (granted.isEmpty()) request.deny() else request.grant(granted.toTypedArray())
            }
        }
    }

    fun answer(origin: String, callback: GeolocationPermissions.Callback) {
        val permissions =
            listOf(Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_FINE_LOCATION)
                .filter(::isDeclared)
        if (WebPermission.LOCATION !in allows() ||
            permissions.isEmpty()
        ) {
            return callback.invoke(origin, false, false)
        }
        Crosstive.scope.launch {
            Crosstive.requestPermissions(*permissions.toTypedArray())
            // The user may have allowed only the approximate place.
            val isAllowed = permissions.any(::isGranted)
            withContext(Dispatchers.Main) { callback.invoke(origin, isAllowed, false) }
        }
    }
}

/** Lets the user pick the files a page asks for, or take a picture for it. */
internal class PageFiles {
    /** The page waits for exactly one answer, `null` when the user picked nothing. */
    fun pick(answer: ValueCallback<Array<Uri>?>, params: FileChooserParams) {
        val activity = Crosstive.currentActivity as? ComponentActivity ?: return answer.onReceiveValue(null)
        Crosstive.scope.launch {
            // An app that declares the camera permission must have it, also for the camera app.
            val mayCapture = when {
                !isDeclared(Manifest.permission.CAMERA) -> true
                params.isCaptureEnabled -> Crosstive.requestPermissions(Manifest.permission.CAMERA)
                else -> isGranted(Manifest.permission.CAMERA)
            }
            forgetCaptures()
            withContext(Dispatchers.Main) { show(activity, answer, params, mayCapture) }
        }
    }

    private fun show(
        activity: ComponentActivity,
        answer: ValueCallback<Array<Uri>?>,
        params: FileChooserParams,
        mayCapture: Boolean
    ) {
        val picture = capture("image", MediaStore.ACTION_IMAGE_CAPTURE, "jpg", params).takeIf { mayCapture }
        val video = capture("video", MediaStore.ACTION_VIDEO_CAPTURE, "mp4", params).takeIf { mayCapture }
        val captures = listOfNotNull(picture, video)
        val direct = captures.singleOrNull()?.takeIf { params.isCaptureEnabled }
        val files = params.createIntent()
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.mode == FileChooserParams.MODE_OPEN_MULTIPLE)
        val intent = direct?.first ?: Intent.createChooser(files, params.title)
            .putExtra(Intent.EXTRA_INITIAL_INTENTS, captures.map { it.first }.toTypedArray())

        lateinit var launcher: ActivityResultLauncher<Intent>
        launcher = activity.activityResultRegistry.register(
            "crosstive-web-views-${UUID.randomUUID()}",
            StartActivityForResult()
        ) { result ->
            launcher.unregister()
            val taken = captures.map { it.second }.filter { it.length() > 0 }.map(::shared)
            val several = result.data?.clipData
            val picked = if (several == null) {
                listOfNotNull(result.data?.data)
            } else {
                (0 until several.itemCount).mapNotNull { several.getItemAt(it).uri }
            }
            val uris = picked.filterNot(::isOwn).ifEmpty { taken }
            answer.onReceiveValue(
                uris.toTypedArray().takeIf { it.isNotEmpty() && result.resultCode == Activity.RESULT_OK }
            )
        }
        try {
            launcher.launch(intent)
        } catch (_: ActivityNotFoundException) {
            launcher.unregister()
            answer.onReceiveValue(null)
        }
    }

    /** The camera app's screen for [kind] and the file it writes, when the page takes that kind. */
    private fun capture(
        kind: String,
        action: String,
        extension: String,
        params: FileChooserParams
    ): Pair<Intent, File>? {
        val types = params.acceptTypes.orEmpty().filter { it.isNotBlank() }
        val isTaken =
            types.isEmpty() || types.any { it == "*/*" || it.startsWith("$kind/") || it == ".$extension" }
        if (!isTaken) return null
        val file = File(directory(), "${UUID.randomUUID()}.$extension")
        val intent = Intent(action)
            .putExtra(MediaStore.EXTRA_OUTPUT, shared(file))
            .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        return (intent to file).takeIf {
            intent.resolveActivity(Crosstive.applicationContext.packageManager) != null
        }
    }

    /** Whether [uri] names a file of this app. Another app must not hand the page one of those. */
    private fun isOwn(uri: Uri): Boolean {
        if (uri.scheme != "content") return true
        // The authority may begin with a user, as in `10@com.example.files`.
        val name = uri.authority.orEmpty().substringAfterLast('@')
        val context = Crosstive.applicationContext
        return context.packageManager.resolveContentProvider(name, 0)?.packageName == context.packageName
    }

    /** Deletes what the user took for pages before. A page may still send what is from today. */
    private fun forgetCaptures() {
        val yesterday = System.currentTimeMillis() - 24 * 60 * 60 * 1000
        directory().listFiles().orEmpty().filter { it.lastModified() < yesterday }.forEach(File::delete)
    }

    private fun directory() =
        File(Crosstive.applicationContext.cacheDir, "crosstive-web-views").apply { mkdirs() }

    private fun shared(file: File): Uri = Crosstive.applicationContext.let {
        FileProvider.getUriForFile(it, "${it.packageName}.crosstive.webviews", file)
    }
}

/** Shows what a page wants on the whole screen, such as a video, over the app. */
internal class PageFullscreen {
    private var shown: View? = null
    val isShown get() = shown != null
    private var ended: WebChromeClient.CustomViewCallback? = null

    /** The system's bars that were there before. The app may have hidden one. */
    private var bars = 0
    private val back = object : OnBackPressedCallback(true) {
        override fun handleOnBackPressed() = leave()
    }

    fun enter(view: View, callback: WebChromeClient.CustomViewCallback) {
        val activity = Crosstive.currentActivity as? ComponentActivity
        if (shown != null || activity == null) return callback.onCustomViewHidden()
        val cover = FrameLayout(activity).apply {
            setBackgroundColor(Color.BLACK)
            addView(view, FILL)
        }
        (activity.window.decorView as ViewGroup).addView(cover, FILL)
        shown = cover
        ended = callback
        activity.onBackPressedDispatcher.addCallback(back)
        val insets = ViewCompat.getRootWindowInsets(activity.window.decorView)
        bars = listOf(WindowInsetsCompat.Type.statusBars(), WindowInsetsCompat.Type.navigationBars())
            .filter { insets?.isVisible(it) != false }
            .fold(0, Int::or)
        WindowCompat.getInsetsController(activity.window, cover).run {
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            hide(WindowInsetsCompat.Type.systemBars())
        }
    }

    fun leave() {
        val cover = shown ?: return
        shown = null
        back.remove()
        (cover.context as? Activity)?.let {
            WindowCompat.getInsetsController(it.window, cover).show(bars)
        }
        (cover.parent as? ViewGroup)?.removeView(cover)
        ended?.onCustomViewHidden()
        ended = null
    }

    private companion object {
        val FILL =
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
    }
}
