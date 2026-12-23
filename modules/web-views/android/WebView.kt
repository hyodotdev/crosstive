package io.github.hyodotdev.crosstive.webviews

import android.annotation.SuppressLint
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
    private val puller = SwipeRefreshLayout(context)

    private var bridge: ScriptHandler? = null
    private var own: ScriptHandler? = null

    /** The profile of a view that keeps nothing. */
    private var profile: String? = null

    /** Where the page itself is going, or is. */
    private var going = ""

    /** The address that did not load. The view hides Android's page about it. */
    private var failed: String? = null
    private var isLoading = false

    /** What the app knows, which begins with an empty view. */
    private var last = WebPage("", "", false, 1.0, false, false)

    /** Whether the page the app asked for is there, so scripts and messages reach it. */
    private var isReady = false
    private val waiting = mutableListOf<String>()

    private val permissions = PagePermissions { props?.allows.orEmpty() }
    private val files = PageFiles()
    private val fullscreen = PageFullscreen()

    private var owner: LifecycleOwner? = null
    private val back = object : OnBackPressedCallback(false) {
        override fun handleOnBackPressed() = goBack()
    }

    init {
        addView(puller, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
        puller.setOnRefreshListener { reload() }
        // Up to Android 15 the button is a key, which React Native takes before any callback.
        ViewCompat.addOnUnhandledKeyEventListener(this) { _, event ->
            val isBack = event.keyCode == KeyEvent.KEYCODE_BACK && back.isEnabled
            if (isBack && event.action == KeyEvent.ACTION_UP && !event.isCanceled) goBack()
            isBack
        }
    }

    override fun update(props: WebViewProps) {
        val old = this.props
        this.props = props
        val web = web ?: make(props) ?: return
        show(props, old, web)
        if (old == null || old.url != props.url || old.html != props.html || old.baseUrl != props.baseUrl) {
            load(props, web)
        }
        tell()
    }

    // region Commands

    override fun reload() {
        val props = props ?: return
        val failed = failed
        val web = web
        when {
            web == null -> make(props)?.let {
                // The system ended the page before.
                show(props, null, it)
                if (failed == null || failed == props.url) load(props, it) else open(failed, it)
            }

            failed != null -> open(failed, web)

            else -> web.reload()
        }
    }

    override fun stop() {
        web?.stopLoading()
        settle()
    }

    override fun goBack() {
        web?.goBack()
    }

    override fun goForward() {
        web?.goForward()
    }

    override fun runScript(script: String) = run(script)

    override fun postMessage(data: Json) {
        // The user may have gone to another site since.
        if (isReady && !mayTalk(Site.of(web?.url))) return
        run(PageScripts.message(data))
    }

    private fun run(script: String) {
        if (isReady) web?.evaluateJavascript(script, null) else waiting += script
    }

    // endregion

    // region The system's view

    @SuppressLint("SetJavaScriptEnabled", "RequiresFeature")
    private fun make(props: WebViewProps): Page? {
        val web = try {
            // Its dialogs and menus need an activity.
            Page(Crosstive.currentActivity ?: context)
        } catch (error: AndroidRuntimeException) {
            events.failed(
                WebFailure(props.url.orEmpty(), WebFailureReason.OTHER, null, error.message.orEmpty())
            )
            return null
        }
        if (props.keepsData == false) {
            // Before anything else touches the view.
            profile = PrivateProfiles.open(web)
            if (profile == null) {
                web.destroy()
                val message = "keepsData: false needs a newer Android System WebView"
                events.failed(WebFailure(props.url.orEmpty(), WebFailureReason.OTHER, null, message))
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
            events.download(
                WebDownload(url, name, type?.ifEmpty { null }, bytes.toDouble().takeIf { it > 0 }, agent)
            )
            settle()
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
        puller.addView(web)
        this.web = web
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
        puller.isEnabled = props.pullToRefresh == true
        val isDebug = context.applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0
        SystemWebView.setWebContentsDebuggingEnabled(props.inspectable ?: isDebug)
    }

    private fun load(props: WebViewProps, web: Page) {
        isReady = false
        val html = props.html
        val url = props.url
        if (html != null) {
            begin(props.baseUrl.orEmpty())
            web.loadDataWithBaseURL(props.baseUrl, html, "text/html", "utf-8", props.baseUrl)
        } else if (!url.isNullOrEmpty()) {
            if (Uri.parse(url).normalizeScheme().scheme in Site.WEB + "file") {
                open(url, web)
            } else {
                events.failed(WebFailure(url, WebFailureReason.OTHER, null, "Not a web or file address"))
            }
        }
    }

    private fun open(url: String, web: Page) {
        begin(url)
        web.loadUrl(url, if (url == props?.url) props?.headers.orEmpty() else emptyMap())
    }

    private fun begin(url: String) {
        going = url
        isLoading = true
        reveal()
    }

    // endregion

    // region What the page is and what happened to it

    /** Tells the app about the page when something about it changed. */
    private fun tell() {
        val web = web ?: return
        back.isEnabled = props?.goesBack == true && web.canGoBack()
        if (!isLoading) puller.isRefreshing = false
        val failed = failed
        val page = WebPage(
            url = failed ?: address(web.url),
            title = if (failed == null) title(web) else "",
            isLoading = isLoading,
            progress = if (isLoading) web.progress / 100.0 else 1.0,
            canGoBack = web.canGoBack(),
            canGoForward = web.canGoForward()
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

    /** Nothing loads any more. */
    private fun settle() {
        isLoading = false
        tell()
    }

    private fun fail(url: String, reason: WebFailureReason, message: String) {
        failed = url
        isLoading = false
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
                events.message(WebMessage(PageScripts.value(parts.opt(1)), site?.toString() ?: "null"))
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

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        val activity = Crosstive.currentActivity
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
        drop()
    }

    private fun drop() {
        val web = web ?: return
        this.web = null
        bridge = null
        own = null
        isReady = false
        puller.removeView(web)
        profile?.let { PrivateProfiles.empty(it) }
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
                        leave(url, WebLinkReason.SITE)
                    } else {
                        going = url.toString()
                        false
                    }
                }

                "about", "blob", "data", "javascript" -> false

                "file" -> !view.settings.allowFileAccess

                else -> leave(url, WebLinkReason.APP)
            }
        }

        private fun leave(url: Uri, reason: WebLinkReason): Boolean {
            events.linkLeft(WebLink(url.toString(), reason))
            settle()
            return true
        }

        override fun onPageStarted(view: SystemWebView, url: String, icon: Bitmap?) {
            isLoading = true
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
            if (!isLoading || failed != null) return
            isLoading = false
            isReady = true
            tell()
            events.loaded(WebLoad(address(url)))
            val scripts = waiting.toList()
            waiting.clear()
            scripts.forEach(::run)
        }

        override fun onReceivedError(
            view: SystemWebView,
            request: WebResourceRequest,
            error: WebResourceError
        ) {
            if (!request.isForMainFrame) return
            val message = error.description.toString()
            // The view stopped the load itself.
            if ("ERR_ABORTED" in message) return settle()
            fail(request.url.toString(), reason(error.errorCode, message), message)
        }

        private fun reason(code: Int, message: String) = when {
            "ERR_INTERNET_DISCONNECTED" in message -> WebFailureReason.OFFLINE

            "ERR_CLEARTEXT_NOT_PERMITTED" in message -> WebFailureReason.INSECURE

            else -> when (code) {
                ERROR_HOST_LOOKUP, ERROR_CONNECT, ERROR_FILE_NOT_FOUND -> WebFailureReason.NOT_FOUND
                ERROR_TIMEOUT -> WebFailureReason.TIMEOUT
                ERROR_FAILED_SSL_HANDSHAKE -> WebFailureReason.INSECURE
                else -> WebFailureReason.OTHER
            }
        }

        override fun onReceivedSslError(view: SystemWebView, handler: SslErrorHandler, error: SslError) {
            handler.cancel()
            if (error.url == going) fail(error.url, WebFailureReason.INSECURE, error.toString())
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
            drop()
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
            val window = SystemWebView(view.context)
            window.webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(
                    view: SystemWebView,
                    request: WebResourceRequest
                ): Boolean {
                    val url = request.url.normalizeScheme()
                    val reason = if (url.scheme in Site.WEB) WebLinkReason.WINDOW else WebLinkReason.APP
                    events.linkLeft(WebLink(url.toString(), reason))
                    view.post { view.destroy() }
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
