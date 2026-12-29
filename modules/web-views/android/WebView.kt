package io.github.hyodotdev.crosstive.webviews

import android.annotation.SuppressLint
import android.app.Activity
import android.content.Context
import android.content.pm.ApplicationInfo
import android.graphics.Bitmap
import android.graphics.Color
import android.net.Uri
import android.net.http.SslError
import android.os.Message
import android.util.AndroidRuntimeException
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.webkit.CookieManager
import android.webkit.GeolocationPermissions
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView as SystemWebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.OnBackPressedCallback
import androidx.activity.OnBackPressedDispatcherOwner
import androidx.core.view.ViewCompat
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import androidx.swiperefreshlayout.widget.SwipeRefreshLayout
import androidx.webkit.ScriptHandler
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.facebook.react.bridge.ReactContext
import io.github.hyodotdev.crosstive.Crosstive
import io.github.hyodotdev.crosstive.Json
import org.json.JSONArray
import org.json.JSONException

/** The system's web view, which can also hold still. */
@SuppressLint("ViewConstructor")
private class Page(context: Context) : SystemWebView(context) {
    var scrolls = true

    override fun overScrollBy(
        deltaX: Int,
        deltaY: Int,
        scrollX: Int,
        scrollY: Int,
        scrollRangeX: Int,
        scrollRangeY: Int,
        maxOverScrollX: Int,
        maxOverScrollY: Int,
        isTouchEvent: Boolean
    ): Boolean = scrolls &&
        super.overScrollBy(
            deltaX,
            deltaY,
            scrollX,
            scrollY,
            scrollRangeX,
            scrollRangeY,
            maxOverScrollX,
            maxOverScrollY,
            isTouchEvent
        )
}

/** A web page the app shows. Everything runs on the main thread. */
class WebView(context: Context) :
    FrameLayout(context),
    WebViewSpec,
    DefaultLifecycleObserver,
    AutoCloseable {
    override var events = WebViewEvents()

    private var props: WebViewProps? = null
    private var web: Page? = null

    /** Holds [web]. It lays out only the first child it ever had, so each web view gets its own. */
    private var puller: SwipeRefreshLayout? = null

    /** The view nobody sees that tells where a new window would go. */
    private var window: SystemWebView? = null

    private var bridge: ScriptHandler? = null
    private var own: ScriptHandler? = null

    /** The profile of a view that keeps nothing. */
    private var profile: String? = null

    /** Where the page itself is going, or is. */
    private var going = ""

    /** The page the view asked the network for last, also after a form or a way back. */
    @Volatile private var asked = ""

    /**
     * The address that did not load, empty for the page from `html`. The view hides Android's
     * page about it.
     */
    private var failed: String? = null

    /** Whether [failed] never reached Android's page about it, which can then keep the page before. */
    private var isRefused = false
    private var loading = false

    /** Whether the page the view last asked for has begun to arrive. */
    private var hasStarted = false

    /** Where the page wanted to go and did not. Android reports it as finished all the same. */
    private var cancelled: String? = null

    /** What the app knows, which begins with an empty view. */
    private var last = WebPage("", "", false, 1.0, false, false)

    /** Whether the page the app asked for is there, so scripts and messages reach it. */
    private var isReady = false

    /** Whether the page that is there finished, also while another one is asked for. */
    private var isWhole = false
    private val waiting = mutableListOf<() -> Unit>()

    private val permissions = PagePermissions { props?.allows.orEmpty() }
    private val files = PageFiles()
    private val fullscreen = PageFullscreen()

    private var owner: LifecycleOwner? = null
    private val back = object : OnBackPressedCallback(false) {
        override fun handleOnBackPressed() = goBack()
    }

    init {
        // Up to Android 15 the button is a key, which React Native takes before any callback.
        ViewCompat.addOnUnhandledKeyEventListener(this) { _, event ->
            val leaves = fullscreen.isShown
            val isBack = event.keyCode == KeyEvent.KEYCODE_BACK && (leaves || back.isEnabled)
            if (isBack && event.action == KeyEvent.ACTION_UP && !event.isCanceled) {
                if (leaves) fullscreen.leave() else goBack()
            }
            isBack
        }
    }

    override fun update(props: WebViewProps) {
        val old = this.props
        this.props = props
        val isNew =
            old == null || old.url != props.url || old.html != props.html || old.baseUrl != props.baseUrl
        // After the system ended a page, only `reload` or another page starts a web view again.
        if (web == null && !isNew) return
        val web = web?.also { show(props, old, it) } ?: make(props) ?: return
        if (isNew) load(props, web)
        tell()
    }

    // region Commands

    override fun reload() {
        val props = props ?: return
        val failed = failed
        val web = web
        when {
            // The system ended the page before.
            web == null -> make(props)?.let { retry(failed, props, it) }

            failed != null -> retry(failed, props, web)

            else -> web.reload()
        }
    }

    private fun retry(failed: String?, props: WebViewProps, web: Page) {
        if (failed != null && canOpen(failed)) open(failed, web) else load(props, web)
    }

    override fun stop() {
        web?.stopLoading()
        settle()
    }

    override fun goBack() {
        if (!hidesPage) {
            web?.goBack()
            return
        }
        // What waits was for the page that failed.
        waiting.clear()
        isReady = isWhole
        reveal()
    }

    override fun goForward() {
        web?.goForward()
    }

    override fun runScript(script: String) = whenReady { web?.evaluateJavascript(script, null) }

    override fun postMessage(data: Json) = whenReady {
        // The page may have led to another site since.
        val site = Site.of(if (isOwnPage) props?.baseUrl else web?.url)
        if (mayTalk(site)) web?.evaluateJavascript(PageScripts.message(data), null)
    }

    private fun whenReady(command: () -> Unit) {
        if (isReady) command() else waiting += command
    }

    // endregion

    // region The system's view

    @SuppressLint("SetJavaScriptEnabled", "RequiresFeature")
    private fun make(props: WebViewProps): Page? {
        val web = try {
            // Its dialogs and menus need an activity.
            Page(activity ?: context)
        } catch (error: AndroidRuntimeException) {
            events.failed(
                WebFailure(props.url.orEmpty(), WebFailureReason.FAILED, null, error.message.orEmpty())
            )
            return null
        }
        if (props.keepsData == false) {
            // Before anything else touches the view.
            profile = PrivateProfiles.open(web)
            if (profile == null) {
                web.destroy()
                val message = "keepsData: false needs a newer Android System WebView"
                events.failed(WebFailure(props.url.orEmpty(), WebFailureReason.FAILED, null, message))
                return null
            }
        }
        web.settings.run {
            domStorageEnabled = true
            useWideViewPort = true
            loadWithOverviewMode = true
            builtInZoomControls = true
            displayZoomControls = false
            allowContentAccess = false
        }
        web.webViewClient = Client()
        web.webChromeClient = Chrome()
        web.setDownloadListener { url, agent, disposition, type, bytes ->
            val name = URLUtil.guessFileName(url, disposition, type)
            events.downloadStarted(
                WebDownload(url, name, type?.ifEmpty { null }, bytes.toDouble().takeIf { it > 0 }, agent)
            )
            cancel(url)
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(web, PageScripts.PORT, EVERY_FRAME) {
                    _,
                    message,
                    origin,
                    isMain,
                    _
                ->
                received(message.data, Site.of(origin.toString()), isMain)
            }
        }
        bridge = atStart(web, PageScripts.BRIDGE)
        val fill = LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT)
        puller = SwipeRefreshLayout(context).also {
            it.addView(web)
            it.setOnRefreshListener { reload() }
            addView(it, fill)
        }
        this.web = web
        show(props, null, web)
        return web
    }

    /** Runs [script] in every frame before its own scripts, where the web view can. */
    @SuppressLint("RequiresFeature")
    private fun atStart(web: Page, script: String): ScriptHandler? =
        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(web, script, EVERY_FRAME)
        } else {
            null
        }

    @SuppressLint("SetJavaScriptEnabled")
    private fun show(props: WebViewProps, old: WebViewProps?, web: Page) {
        if (old == null || old.script != props.script) {
            own?.remove()
            own = props.script?.let { atStart(web, PageScripts.own(it)) }
        }
        web.settings.run {
            javaScriptEnabled = props.javaScript != false
            allowFileAccess = props.url?.startsWith("file:") == true
            mediaPlaybackRequiresUserGesture = props.autoplays != true
            setSupportZoom(props.zooms != false)
            // Without support a link that wants a window opens in this one.
            setSupportMultipleWindows(props.opensWindows == false)
            val agent = props.userAgent
                ?: listOfNotNull(WebSettings.getDefaultUserAgent(context), props.appName).joinToString(" ")
            // Setting it loads the page again, even to the same text.
            if (userAgentString != agent) userAgentString = agent
        }
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, props.thirdPartyCookiesAndroid == true)
        web.scrolls = props.scrolls != false
        web.isVerticalScrollBarEnabled = web.scrolls
        web.isHorizontalScrollBarEnabled = web.scrolls
        web.setBackgroundColor(if (props.transparent == true) Color.TRANSPARENT else Color.WHITE)
        puller?.isEnabled = props.pullToRefresh == true
        val isDebug = context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0
        SystemWebView.setWebContentsDebuggingEnabled(props.inspectable ?: isDebug)
    }

    private fun load(props: WebViewProps, web: Page) {
        isReady = false
        val html = props.html
        val url = props.url
        if (html != null) {
            begin("")
            // Without an address in its history, this page is not mistaken for the real one there.
            web.loadDataWithBaseURL(props.baseUrl, html, "text/html", "utf-8", null)
        } else if (!url.isNullOrEmpty()) {
            if (canOpen(url)) {
                open(url, web)
            } else {
                web.stopLoading()
                fail(url, WebFailureReason.FAILED, "Not a web or file address", isRefused = true)
            }
        }
    }

    private fun canOpen(url: String) = Uri.parse(url).normalizeScheme().scheme in Site.WEB + "file"

    private fun open(url: String, web: Page) {
        begin(url)
        web.loadUrl(url, if (url == props?.url) props?.headers.orEmpty() else emptyMap())
    }

    private fun begin(url: String) {
        going = url
        loading = true
        hasStarted = false
        cancelled = null
        // What failed before stays hidden until the next page is there.
        failed = null
        tell()
    }

    // endregion

    // region What the page is and what happened to it

    /** Tells the app about the page when something about it changed. */
    private fun tell() {
        // There is none after the system ended the page.
        val web = web
        val canGoBack = web?.canGoBack() == true || hidesPage
        back.isEnabled = props?.goesBack == true && canGoBack
        if (!loading) puller?.isRefreshing = false
        val failed = failed
        val page = WebPage(
            url = failed ?: address(web?.url),
            title = if (failed == null && web != null) title(web) else "",
            loading = loading,
            progress = if (loading && web != null) web.progress / 100.0 else 1.0,
            canGoBack = canGoBack,
            canGoForward = web?.canGoForward() == true
        )
        if (page == last) return
        last = page
        events.changed(page)
    }

    /** The title of the page. Android makes up one from the address when it has none. */
    private fun title(web: Page): String {
        val title = web.title.orEmpty()
        val isMadeUp =
            title.substringAfter("://") == web.url.orEmpty().substringAfter("://").removeSuffix("/")
        return if (isMadeUp || title == web.url) "" else title
    }

    /** The address as the app sees it: a page from `html` has none. */
    private fun address(url: String?) =
        url?.takeUnless { it.startsWith("about:") || it.startsWith("data:") }.orEmpty()

    /** Whether the view shows the page from `html`, and not one the user went to from it. */
    private val isOwnPage get() = props?.html != null && address(web?.url).isEmpty()

    /** Whether the page before [failed] is still there, hidden. The history tells, as it has no other. */
    private val hidesPage: Boolean
        get() {
            if (!isRefused || failed == null) return false
            val shown = web?.copyBackForwardList()?.currentItem?.url
            return !shown.isNullOrEmpty() && shown != failed
        }

    /** Nothing loads any more. */
    private fun settle() {
        loading = false
        tell()
    }

    /** The view does not go to [url]. A page that is arriving meanwhile goes on. */
    private fun cancel(url: String) {
        cancelled = url
        if (hasStarted) tell() else settle()
    }

    private fun fail(url: String, reason: WebFailureReason, message: String, isRefused: Boolean = false) {
        failed = url
        this.isRefused = isRefused
        loading = false
        web?.visibility = View.INVISIBLE
        events.failed(WebFailure(url, reason, null, message))
        tell()
    }

    private fun reveal() {
        failed = null
        web?.visibility = View.VISIBLE
        tell()
    }

    // endregion

    // region Messages

    private fun received(text: String?, site: Site?, isMain: Boolean) {
        val parts = try {
            JSONArray(text.orEmpty())
        } catch (_: JSONException) {
            return
        }
        when (parts.optString(0)) {
            "height" -> if (isMain && failed == null) events.sized(WebSize(parts.optDouble(1)))

            // A frame without a site could be anyone's.
            "message" -> if (mayTalk(site) && (isMain || site != null)) {
                events.messageReceived(WebMessage(Json.from(parts.opt(1)), site?.toString() ?: "null"))
            }
        }
    }

    /** Whether the app exchanges messages with [site], or with a page that has none. */
    private fun mayTalk(site: Site?): Boolean {
        val props = props ?: return false
        val rules = props.messageOrigins
            ?: return site == Site.of(if (props.html == null) props.url else props.baseUrl)
        return site?.matches(rules) ?: ("*" in rules || (props.html != null && props.baseUrl == null))
    }

    // endregion

    // region Window and activity

    /** The activity the view is in, also while a prompt covers it. */
    private val activity: Activity?
        get() = (context as? ReactContext)?.currentActivity ?: Crosstive.currentActivity

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        val activity = activity
        owner = activity as? LifecycleOwner
        // Later callbacks come first, so this one is before the screen's own.
        (activity as? OnBackPressedDispatcherOwner)?.onBackPressedDispatcher?.addCallback(back)
        owner?.lifecycle?.addObserver(this) ?: web?.onResume()
    }

    override fun onDetachedFromWindow() {
        super.onDetachedFromWindow()
        back.remove()
        owner?.lifecycle?.removeObserver(this)
        owner = null
        // Media stops with the screen, and goes on when the user comes back to it.
        web?.onPause()
    }

    override fun onStart(owner: LifecycleOwner) {
        web?.onResume()
    }

    override fun onStop(owner: LifecycleOwner) {
        web?.onPause()
    }

    override fun onInterceptTouchEvent(event: MotionEvent): Boolean {
        // A list around this view must not take the finger from a page that scrolls.
        val web = web
        if (event.actionMasked == MotionEvent.ACTION_DOWN && web?.scrolls == true) {
            val moves = listOf(-1, 1).any { web.canScrollVertically(it) || web.canScrollHorizontally(it) }
            if (moves) parent?.requestDisallowInterceptTouchEvent(true)
        }
        return super.onInterceptTouchEvent(event)
    }

    override fun close() {
        fullscreen.leave()
        window?.destroy()
        window = null
        val web = web ?: return
        this.web = null
        bridge = null
        own = null
        isReady = false
        removeView(puller)
        puller?.removeView(web)
        puller = null
        profile?.let {
            web.clearCache(true)
            PrivateProfiles.empty(it)
        }
        profile = null
        web.destroy()
    }

    // endregion

    private inner class Client : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: SystemWebView, request: WebResourceRequest): Boolean {
            val url = request.url.normalizeScheme()
            return when (url.scheme) {
                "http", "https" -> {
                    if (!request.isForMainFrame) return false
                    val opens = props?.opens
                    val site = Site.of(url.toString())
                    if (opens != null && site != Site.of(props?.url) && site?.matches(opens) != true) {
                        leave(request, WebLinkReason.SITE)
                    } else {
                        going = url.toString()
                        false
                    }
                }

                "about", "blob", "data", "javascript" -> false

                "file" -> !view.settings.allowFileAccess

                else -> leave(request, WebLinkReason.APP)
            }
        }

        private fun leave(request: WebResourceRequest, reason: WebLinkReason): Boolean {
            events.linkLeft(WebLink(request.url.normalizeScheme().toString(), reason))
            if (request.isForMainFrame) cancel(request.url.toString())
            return true
        }

        override fun onPageStarted(view: SystemWebView, url: String, icon: Bitmap?) {
            loading = true
            hasStarted = true
            isWhole = false
            cancelled = null
            going = url
            if (url != failed) reveal()
            if (bridge == null) {
                // An older web view runs these a little late.
                view.evaluateJavascript(PageScripts.BRIDGE, null)
                props?.script?.let { view.evaluateJavascript(PageScripts.own(it), null) }
            }
        }

        override fun doUpdateVisitedHistory(view: SystemWebView, url: String, isReload: Boolean) = tell()

        override fun onPageFinished(view: SystemWebView, url: String) {
            // It also comes for a page that failed, and twice for some pages.
            if (!loading || failed != null || url == cancelled) return
            // The page before stopped for the one the app asked for, which has yet to start. Only a
            // new place in the same page never does.
            if (!hasStarted && url != view.url) return
            loading = false
            isReady = true
            isWhole = true
            tell()
            events.loaded(WebLoad(address(view.url)))
            val commands = waiting.toList()
            waiting.clear()
            commands.forEach { it() }
        }

        override fun onReceivedError(
            view: SystemWebView,
            request: WebResourceRequest,
            error: WebResourceError
        ) {
            if (!request.isForMainFrame) return
            val message = error.description.toString()
            // The view stopped the load itself.
            if ("ERR_ABORTED" in message) return cancel(request.url.toString())
            fail(request.url.toString(), reason(error.errorCode, message), message)
        }

        private fun reason(code: Int, message: String) = when {
            "ERR_INTERNET_DISCONNECTED" in message -> WebFailureReason.NETWORK

            "ERR_CLEARTEXT_NOT_PERMITTED" in message -> WebFailureReason.INSECURE

            else -> when (code) {
                ERROR_HOST_LOOKUP, ERROR_CONNECT, ERROR_IO -> WebFailureReason.NETWORK
                ERROR_FILE_NOT_FOUND -> WebFailureReason.NOT_FOUND
                ERROR_TIMEOUT -> WebFailureReason.TIMED_OUT
                ERROR_FAILED_SSL_HANDSHAKE -> WebFailureReason.INSECURE
                else -> WebFailureReason.FAILED
            }
        }

        /** Called on a thread of the web view, before the request leaves. */
        override fun shouldInterceptRequest(
            view: SystemWebView,
            request: WebResourceRequest
        ): WebResourceResponse? {
            if (request.isForMainFrame) asked = request.url.toString()
            return null
        }

        override fun onReceivedSslError(view: SystemWebView, handler: SslErrorHandler, error: SslError) {
            handler.cancel()
            if (error.url == going ||
                error.url == asked
            ) {
                fail(error.url, WebFailureReason.INSECURE, error.toString(), isRefused = true)
            }
        }

        override fun onReceivedHttpError(
            view: SystemWebView,
            request: WebResourceRequest,
            response: WebResourceResponse
        ) {
            if (!request.isForMainFrame) return
            val message = response.reasonPhrase.orEmpty()
            events.failed(
                WebFailure(
                    request.url.toString(),
                    WebFailureReason.HTTP,
                    response.statusCode.toUInt(),
                    message
                )
            )
        }

        override fun onRenderProcessGone(view: SystemWebView, detail: RenderProcessGoneDetail): Boolean {
            if (view !== web) return true
            val url = failed ?: address(view.url)
            close()
            isWhole = false
            fail(url, WebFailureReason.STOPPED, "The system ended the page's process")
            return true
        }
    }

    private inner class Chrome : WebChromeClient() {
        override fun onProgressChanged(view: SystemWebView, progress: Int) = tell()

        override fun onReceivedTitle(view: SystemWebView, title: String?) = tell()

        override fun onPermissionRequest(request: PermissionRequest) = permissions.answer(request)

        override fun onGeolocationPermissionsShowPrompt(
            origin: String,
            callback: GeolocationPermissions.Callback
        ) = permissions.answer(origin, callback)

        override fun onShowFileChooser(
            view: SystemWebView,
            answer: ValueCallback<Array<Uri>?>,
            params: FileChooserParams
        ): Boolean {
            files.pick(answer, params)
            return true
        }

        override fun onShowCustomView(view: View, callback: CustomViewCallback) =
            fullscreen.enter(view, callback)

        override fun onHideCustomView() = fullscreen.leave()

        /** Reads where the new window would go from a view nobody sees. */
        override fun onCreateWindow(
            view: SystemWebView,
            isDialog: Boolean,
            isUserGesture: Boolean,
            result: Message
        ): Boolean {
            if (!isUserGesture) return false
            window?.destroy()
            val window = SystemWebView(view.context)
            this@WebView.window = window
            window.webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(
                    view: SystemWebView,
                    request: WebResourceRequest
                ): Boolean {
                    val url = request.url.normalizeScheme()
                    val reason = if (url.scheme in Site.WEB) WebLinkReason.WINDOW else WebLinkReason.APP
                    events.linkLeft(WebLink(url.toString(), reason))
                    view.post {
                        view.destroy()
                        if (this@WebView.window === view) this@WebView.window = null
                    }
                    return true
                }
            }
            (result.obj as SystemWebView.WebViewTransport).webView = window
            result.sendToTarget()
            return true
        }
    }

    private companion object {
        val EVERY_FRAME = setOf("*")
    }
}
