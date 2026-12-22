package io.github.hyodotdev.crosstive.print

import android.annotation.SuppressLint
import android.annotation.TargetApi
import android.content.Context
import android.os.Build
import android.view.ContextThemeWrapper
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import kotlin.coroutines.resume
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.delay
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull

/** HTML in a web view with everything it links to loaded. Main thread only. */
internal class WebPage(context: Context) {
    // Paper is white, also while the app is dark.
    private val light = ContextThemeWrapper(context, android.R.style.Theme_DeviceDefault_Light_NoActionBar)

    val view: WebView = try {
        WebView(light)
    } catch (error: RuntimeException) {
        // The device has no web view, or is updating it.
        throw PrintError.Failed(error.toString())
    }

    /** Ends with why the page is gone. */
    private val gone = CompletableDeferred<Unit>()

    /** Loads [html], which may take [LIMIT_MS]. */
    @SuppressLint("SetJavaScriptEnabled")
    suspend fun load(html: String) {
        view.isVerticalScrollBarEnabled = false
        view.isHorizontalScrollBarEnabled = false
        view.settings.apply {
            // The module asks the page itself whether its pictures and fonts are there.
            javaScriptEnabled = true
            // Shows the app's own files, such as a picture in its cache directory.
            allowFileAccess = true
            // The user's text size is for screens.
            textZoom = 100
            minimumFontSize = 1
            minimumLogicalFontSize = 1
        }
        val loaded = CompletableDeferred<Unit>()
        view.webViewClient = object : WebViewClient() {
            override fun onPageFinished(view: WebView, url: String?) {
                loaded.complete(Unit)
            }

            // The HTML is what prints, and not a page it would go on to.
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest) = true

            @TargetApi(Build.VERSION_CODES.O)
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                val error = PrintError.Failed("Android closed the page.")
                loaded.completeExceptionally(error)
                gone.completeExceptionally(error)
                // Otherwise Android closes the app too.
                return true
            }
        }
        withTimeoutOrNull(LIMIT_MS) {
            // Only a page that comes from a file may show the app's files.
            view.loadDataWithBaseURL("file:///", withoutScripts(html), "text/html", "utf-8", null)
            loaded.await()
            run(PageScripts.PREPARE)
            while (run(PageScripts.IS_READY) != "true") delay(50)
        } ?: throw PrintError.Failed("The page did not load within ${LIMIT_MS / 1000} seconds.")
    }

    /** Runs [script] in the page and returns its result as JSON. */
    suspend fun run(script: String): String =
        answer { done -> view.evaluateJavascript(script) { done(it ?: "null") } }

    /** Waits until the next drawing of [view] shows the page as it is now. */
    suspend fun settle() = answer<Unit> { done ->
        view.postVisualStateCallback(
            0,
            object : WebView.VisualStateCallback() {
                override fun onComplete(request: Long) = done(Unit)
            }
        )
    }

    /** The page answers nothing once its process is gone or hangs. */
    private suspend fun <T : Any> answer(ask: ((T) -> Unit) -> Unit): T = withTimeoutOrNull(LIMIT_MS) {
        suspendCancellableCoroutine<T> { waiting ->
            val watching = gone.invokeOnCompletion { error ->
                if (error != null && waiting.isActive) waiting.resumeWith(Result.failure(error))
            }
            ask { answer ->
                watching.dispose()
                if (waiting.isActive) waiting.resume(answer)
            }
        }
    } ?: throw PrintError.Failed("The page did not answer within ${LIMIT_MS / 1000} seconds.")

    /** A policy stops the scripts of [html], but not `evaluateJavascript`. */
    private fun withoutScripts(html: String): String {
        // The policy counts only when nothing but the doctype is in front of it.
        val start = BEFORE_HTML.find(html)!!
        return start.groupValues[1] + NO_SCRIPTS + html.substring(start.range.last + 1)
    }

    fun close() {
        view.stopLoading()
        view.destroy()
    }

    private companion object {
        const val LIMIT_MS = 30_000L

        /** A page inside the page would have a policy of its own. */
        const val NO_SCRIPTS = "<meta http-equiv=\"Content-Security-Policy\" " +
            "content=\"script-src 'none'; frame-src 'none'; object-src 'none'\">"

        /** What a browser skips before the doctype, by its own rules for a space and a comment, and the doctype. */
        val BEFORE_HTML =
            Regex("""(?i)^\uFEFF?(?:[\t\n\f\r ]++|<!--(?:-?>|[\s\S]*?--!?>)|<\?[^>]*>)*+(<!doctype[^>]*>)?""")
    }
}
