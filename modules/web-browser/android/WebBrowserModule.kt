package io.github.hyodotdev.crosstive.webbrowser

import android.app.Activity
import android.app.Application
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.browser.auth.AuthTabIntent
import androidx.browser.customtabs.CustomTabColorSchemeParams
import androidx.browser.customtabs.CustomTabsClient
import androidx.browser.customtabs.CustomTabsIntent
import androidx.browser.customtabs.CustomTabsServiceConnection
import androidx.browser.customtabs.CustomTabsSession
import io.github.hyodotdev.crosstive.Crosstive
import java.util.UUID
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.CancellableContinuation
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/**
 * The Kotlin implementation of the WebBrowser module: Custom Tabs, and Auth Tab for a sign-in.
 * Its state is read and changed on the main thread only.
 */
class WebBrowserModule : WebBrowserSpec {
    private val application get() = Crosstive.applicationContext as Application

    /** The page `open` shows, or the sign-in that runs. There is one at a time. */
    private var page: Page? = null

    /** The browser service `warmUpAndroid` connected to, kept until the next page closes. */
    private var warm: Warm? = null

    override suspend fun open(url: String, options: BrowserOptions): Unit = withContext(Dispatchers.Main) {
        val uri =
            webUri(url) ?: throw WebBrowserError.InvalidInput("`$url` is no `https://` or `http://` URL.")
        val toolbar = options.toolbarColor?.let(::color)
        val activity = idleActivity()
        val browser = customTabsBrowser()
        try {
            show(activity, endsOnReturn = true) {
                if (browser == null) {
                    activity.startActivity(viewIntent(uri))
                    return@show
                }
                val builder = CustomTabsIntent.Builder()
                warm?.sessionFor(browser)?.let(builder::setSession)
                if (toolbar != null) {
                    builder.setDefaultColorSchemeParams(
                        CustomTabColorSchemeParams.Builder().setToolbarColor(toolbar).build()
                    )
                }
                val tab = builder
                    .setShowTitle(options.showTitleAndroid ?: true)
                    .setUrlBarHidingEnabled(options.barCollapsing ?: true)
                    .build()
                tab.intent.setPackage(browser)
                tab.launchUrl(activity, uri)
            }
        } finally {
            // The browser kept itself ready for this page only.
            coolDown()
        }
    }

    override suspend fun dismiss(): Unit = withContext(Dispatchers.Main) {
        val shown = page ?: return@withContext
        // A Custom Tab or Auth Tab cannot be closed; the app's activity coming back in front of it ends it.
        shown.endOnReturn()
        val back = Intent(application, shown.opener.javaClass).addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
        )
        application.startActivity(back)
        withTimeoutOrNull(DISMISS_TIMEOUT_MS) { shown.ended.await() }
            ?: throw WebBrowserError.Failed("Android did not let the app come back in front of the browser.")
    }

    override suspend fun authenticate(url: String, redirectUrl: String, options: AuthOptions): String? =
        withContext(Dispatchers.Main) {
            val uri =
                webUri(url) ?: throw WebBrowserError.InvalidInput("`$url` is no `https://` or `http://` URL.")
            val redirect = Uri.parse(redirectUrl).normalizeScheme()
            val scheme = redirect.scheme
            if (scheme == null || scheme == "http" || (scheme == "https" && redirect.host.isNullOrEmpty())) {
                throw WebBrowserError.InvalidInput("`$redirectUrl` cannot lead back to the app.")
            }
            val activity = idleActivity()
            val ephemeral = options.ephemeral ?: false
            val browser = customTabsBrowser()
            val returned = if (
                activity is ComponentActivity && browser != null &&
                CustomTabsClient.isAuthTabSupported(application, browser)
            ) {
                authTab(activity, browser, uri, redirect, ephemeral)
            } else {
                customTab(activity, browser, uri, redirect, ephemeral)
            }
            returned?.toString()
        }

    /** Auth Tab returns the redirect itself, with no intent filter in the app. */
    private suspend fun authTab(
        activity: ComponentActivity,
        browser: String,
        uri: Uri,
        redirect: Uri,
        ephemeral: Boolean
    ): Uri? {
        val tab = AuthTabIntent.Builder().setEphemeralBrowsingEnabled(ephemeral).build()
        tab.intent.setPackage(browser)
        return show(activity, endsOnReturn = false) { shown ->
            val launcher = activity.activityResultRegistry.register(
                "crosstive-web-browser-${UUID.randomUUID()}",
                AuthTabIntent.AuthenticateUserResultContract()
            ) { result ->
                val failure = when (result.resultCode) {
                    AuthTabIntent.RESULT_OK -> return@register shown.finish(result.resultUri)

                    AuthTabIntent.RESULT_CANCELED -> return@register shown.finish(null)

                    AuthTabIntent.RESULT_VERIFICATION_FAILED ->
                        "The browser could not verify that the app owns ${redirect.host}: " +
                            "publish /.well-known/assetlinks.json there for the app."

                    AuthTabIntent.RESULT_VERIFICATION_TIMED_OUT ->
                        "The browser timed out verifying that the app owns ${redirect.host}."

                    else -> "The browser ended the sign-in with result ${result.resultCode}."
                }
                shown.fail(WebBrowserError.Failed(failure))
            }
            shown.onEnd(launcher::unregister)
            val scheme = redirect.scheme.orEmpty()
            if (scheme == "https") {
                tab.launch(launcher, uri, redirect.host.orEmpty(), redirect.path.orEmpty().ifEmpty { "/" })
            } else {
                tab.launch(launcher, uri, scheme)
            }
        }
    }

    /** Without Auth Tab the redirect reaches the app as an intent, which the app must handle. */
    private suspend fun customTab(
        activity: Activity,
        browser: String?,
        uri: Uri,
        redirect: Uri,
        ephemeral: Boolean
    ): Uri? {
        val handled = Intent(Intent.ACTION_VIEW, redirect)
            .addCategory(Intent.CATEGORY_BROWSABLE)
            .setPackage(application.packageName)
            .resolveActivity(application.packageManager)
        if (handled == null) {
            throw WebBrowserError.Failed(
                if (redirect.scheme == "https") {
                    "An https redirect needs a browser with Auth Tab, such as Chrome 137 or later."
                } else {
                    "The app does not open $redirect. Add \"${redirect.scheme}\" to `scheme` in crosstive.json."
                }
            )
        }
        return show(activity, endsOnReturn = true) { shown ->
            var launched = false
            // Intents that came before this sign-in are not its answer.
            val stop = Crosstive.onIntent { intent ->
                val data = intent.data
                if (launched && data != null && data.isAt(redirect)) shown.finish(data)
            }
            shown.onEnd(stop)
            if (browser == null) {
                activity.startActivity(viewIntent(uri))
            } else {
                val tab = CustomTabsIntent.Builder().setEphemeralBrowsingEnabled(ephemeral).build()
                tab.intent.setPackage(browser)
                tab.launchUrl(activity, uri)
            }
            launched = true
        }
    }

    override suspend fun warmUpAndroid(url: String?): Unit = withContext(Dispatchers.Main) {
        val uri = url?.let {
            webUri(it) ?: throw WebBrowserError.InvalidInput("`$url` is no `https://` or `http://` URL.")
        }
        val browser = customTabsBrowser() ?: return@withContext
        val connection = warm?.takeIf { it.browser == browser } ?: run {
            coolDown()
            Warm(browser).takeIf { it.bind() }?.also { warm = it }
        } ?: return@withContext
        val client = withTimeoutOrNull(CONNECT_TIMEOUT_MS) { connection.client.await() } ?: return@withContext
        client.warmup(0)
        if (uri != null) connection.session(client)?.mayLaunchUrl(uri, null, null)
    }

    override fun javaScriptStopped() {
        // Only the JavaScript that is gone waited for the page.
        Crosstive.scope.launch(Dispatchers.Main) {
            page?.finish(null)
            coolDown()
        }
    }

    /** The activity on screen. A page that is open, or no activity, makes the app busy. */
    private fun idleActivity(): Activity {
        if (page != null) throw WebBrowserError.Busy()
        return Crosstive.currentActivity ?: throw WebBrowserError.Busy()
    }

    /** The user's default browser when it has Custom Tabs, or `null`. */
    private fun customTabsBrowser(): String? = CustomTabsClient.getPackageName(application, emptyList())

    /**
     * Starts the browser with [launch] from [activity], and waits for its answer. When
     * [endsOnReturn], the user coming back to the app answers `null`.
     */
    private suspend fun show(activity: Activity, endsOnReturn: Boolean, launch: (Page) -> Unit): Uri? =
        suspendCancellableCoroutine { continuation ->
            val shown = Page(activity, endsOnReturn, continuation)
            page = shown
            application.registerActivityLifecycleCallbacks(shown)
            continuation.invokeOnCancellation {
                Crosstive.scope.launch(Dispatchers.Main) { shown.finish(null) }
            }
            try {
                launch(shown)
            } catch (_: ActivityNotFoundException) {
                shown.fail(WebBrowserError.Unavailable())
            } catch (error: RuntimeException) {
                // Such as a browser whose screen this app may not open.
                shown.fail(WebBrowserError.Failed(error.toString()))
            }
        }

    private fun coolDown() {
        warm?.unbind()
        warm = null
    }

    /** A page in the browser, from the moment it opens until its answer. */
    private inner class Page(
        val opener: Activity,
        private var endsOnReturn: Boolean,
        private val continuation: CancellableContinuation<Uri?>
    ) : Application.ActivityLifecycleCallbacks {
        val ended = CompletableDeferred<Unit>()
        private val cleanups = mutableListOf<() -> Unit>()
        private var left = false

        /** Makes the user coming back to the app end the page with `null`, as `dismiss` wants. */
        fun endOnReturn() {
            endsOnReturn = true
        }

        fun onEnd(cleanup: () -> Unit) {
            cleanups += cleanup
        }

        fun finish(returned: Uri?) = end { continuation.resume(returned) }

        fun fail(error: WebBrowserError) = end { continuation.resumeWithException(error) }

        private fun end(answer: () -> Unit) {
            if (!ended.complete(Unit)) return
            application.unregisterActivityLifecycleCallbacks(this)
            for (cleanup in cleanups) cleanup()
            if (page === this) page = null
            if (continuation.isActive) answer()
        }

        override fun onActivityPaused(activity: Activity) {
            if (activity === opener) left = true
        }

        override fun onActivityResumed(activity: Activity) {
            if (left && endsOnReturn) finish(null)
        }

        override fun onActivityDestroyed(activity: Activity) {
            // Its result registry goes with it, and the template restores no state.
            if (activity === opener && !endsOnReturn) {
                fail(WebBrowserError.Failed("The app's screen closed while the sign-in page was open."))
            }
        }

        override fun onActivityCreated(activity: Activity, state: Bundle?) = Unit

        override fun onActivityStarted(activity: Activity) = Unit

        override fun onActivityStopped(activity: Activity) = Unit

        override fun onActivitySaveInstanceState(activity: Activity, state: Bundle) = Unit
    }

    /** A connection to [browser]'s Custom Tabs service, which keeps the browser ready. */
    private inner class Warm(val browser: String) : CustomTabsServiceConnection() {
        val client = CompletableDeferred<CustomTabsClient>()
        private var session: CustomTabsSession? = null

        fun bind(): Boolean = CustomTabsClient.bindCustomTabsService(application, browser, this).also {
            if (!it) unbind()
        }

        fun unbind() {
            try {
                application.unbindService(this)
            } catch (_: IllegalArgumentException) {
                // It was not bound.
            }
        }

        fun session(client: CustomTabsClient): CustomTabsSession? =
            session ?: client.newSession(null).also { session = it }

        fun sessionFor(browser: String): CustomTabsSession? = session.takeIf { browser == this.browser }

        override fun onCustomTabsServiceConnected(name: ComponentName, client: CustomTabsClient) {
            this.client.complete(client)
        }

        override fun onServiceDisconnected(name: ComponentName) {
            if (warm === this) coolDown()
        }
    }

    private companion object {
        const val CONNECT_TIMEOUT_MS = 2_000L
        const val DISMISS_TIMEOUT_MS = 2_000L
    }
}

private fun webUri(text: String): Uri? = Uri.parse(text).normalizeScheme().takeIf {
    (it.scheme == "https" || it.scheme == "http") && !it.host.isNullOrEmpty()
}

private fun viewIntent(uri: Uri) = Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)

/** Whether this URL is [redirect], or below its path, with any query. */
private fun Uri.isAt(redirect: Uri): Boolean = scheme.equals(redirect.scheme, ignoreCase = true) &&
    host.orEmpty().equals(redirect.host.orEmpty(), ignoreCase = true) &&
    path.orEmpty().startsWith(redirect.path.orEmpty())

/** `#RRGGBB` as an opaque color. */
private fun color(text: String): Int {
    if (!Regex("#[0-9a-fA-F]{6}").matches(text)) {
        throw WebBrowserError.InvalidInput("`$text` is not a color written as #RRGGBB.")
    }
    return 0xFF000000.toInt() or text.substring(1).toInt(16)
}
