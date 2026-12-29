package io.github.hyodotdev.crosstive.webviews

import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.util.AndroidRuntimeException
import android.webkit.CookieManager
import android.webkit.WebStorage
import android.webkit.WebView as SystemWebView
import androidx.webkit.CookieManagerCompat
import androidx.webkit.WebViewFeature
import io.github.hyodotdev.crosstive.Crosstive
import java.net.URISyntaxException
import java.text.ParseException
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import kotlin.coroutines.resume
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the WebViews module. */
class WebViewsModule : WebViewsSpec {
    private val context get() = Crosstive.applicationContext

    // region Links

    override suspend fun openLink(url: String): Boolean {
        val link = Uri.parse(url).normalizeScheme()
        if (link.scheme == null) throw WebViewsError.InvalidInput("`$url` has no scheme.")
        if (link.scheme in NOT_LINKS) return false
        return withContext(Dispatchers.Main) {
            if (link.scheme != "intent") return@withContext show(Intent(Intent.ACTION_VIEW, link))
            val intent = try {
                Intent.parseUri(url, Intent.URI_INTENT_SCHEME)
            } catch (_: URISyntaxException) {
                throw WebViewsError.InvalidInput("`$url` is no intent.")
            }
            if (intent.data?.normalizeScheme()?.scheme in NOT_LINKS) return@withContext false
            val fallback = intent.getStringExtra("browser_fallback_url")?.takeIf { Site.of(it) != null }
            show(intent) ||
                fallback?.let { show(Intent(Intent.ACTION_VIEW, Uri.parse(it))) } == true ||
                intent.`package`?.let {
                    show(Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=$it")))
                } ==
                true
        }
    }

    /** Opens [intent] as a browser does: only screens that let pages open them, and none by its name. */
    private fun show(intent: Intent): Boolean {
        intent.addCategory(Intent.CATEGORY_BROWSABLE)
        intent.component = null
        intent.selector = null
        // A page must not hand out access to the app's files.
        intent.flags = Intent.FLAG_ACTIVITY_NEW_TASK
        return try {
            (Crosstive.currentActivity ?: context).startActivity(intent)
            true
        } catch (_: ActivityNotFoundException) {
            false
        } catch (_: SecurityException) {
            false
        }
    }

    // endregion

    // region Data

    override suspend fun cookies(url: String): List<WebCookie> {
        val page = page(url)
        return withContext(Dispatchers.Main) {
            val manager = manager()
            if (WebViewFeature.isFeatureSupported(WebViewFeature.GET_COOKIE_INFO)) {
                CookieManagerCompat.getCookieInfo(manager, page).map(::read)
            } else {
                // An older web view tells only the names and the values.
                manager.getCookie(page).orEmpty().split("; ").filter { it.isNotEmpty() }.map {
                    val (name, value) = pair(it)
                    WebCookie(name, value, null, null, null, null, null)
                }
            }
        }
    }

    override suspend fun setCookie(url: String, cookie: NewCookie) {
        val page = page(url)
        val line =
            line(cookie, Uri.parse(page).host.orEmpty().lowercase())
                ?: throw WebViewsError.InvalidInput("`$url` cannot have this cookie.")
        withContext(Dispatchers.Main) {
            val manager = manager()
            val isKept = suspendCancellableCoroutine { continuation ->
                manager.setCookie(page, line) { continuation.resume(it) }
            }
            if (!isKept) throw WebViewsError.InvalidInput("Android did not take the cookie.")
            manager.flush()
        }
    }

    override suspend fun clearData(data: List<WebData>?) = withContext(Dispatchers.Main) {
        val all = data ?: WebData.entries
        // Without a web view there is nothing to clear.
        val manager = try {
            manager()
        } catch (_: WebViewsError) {
            return@withContext
        }
        if (WebData.COOKIES in all) {
            suspendCancellableCoroutine { continuation ->
                manager.removeAllCookies { continuation.resume(Unit) }
            }
            manager.flush()
        }
        if (WebData.STORAGE in all) WebStorage.getInstance().deleteAllData()
        if (WebData.CACHE in all) SystemWebView(context).apply { clearCache(true) }.destroy()
    }

    private fun page(url: String): String = url.takeIf { Site.of(it) != null }
        ?: throw WebViewsError.InvalidInput("`$url` is no `https://` or `http://` address.")

    private fun manager(): CookieManager = try {
        CookieManager.getInstance()
    } catch (_: AndroidRuntimeException) {
        throw WebViewsError.Unavailable()
    }

    // endregion

    private companion object {
        /** Addresses that name no other app, so a page has no business opening them. */
        val NOT_LINKS = setOf("file", "content", "javascript", "data", "about", "blob", "android.resource")
    }
}

private fun pair(text: String) = text.substringBefore('=') to text.substringAfter('=', "")

/** What `Set-Cookie` holds in [line]. */
private fun read(line: String): WebCookie {
    val parts = line.split(";").map { it.trim() }
    val rest = parts.drop(1).associate { it.substringBefore('=').lowercase() to it.substringAfter('=', "") }
    val (name, value) = pair(parts[0])
    return WebCookie(
        name = name,
        value = value,
        // The dot tells a cookie for the whole site from one for its host only.
        domain = rest["domain"]?.takeIf { it.startsWith(".") }?.drop(1),
        path = rest["path"],
        expiresAt = rest["expires"]?.let(::time),
        secure = "secure" in rest,
        httpOnly = "httponly" in rest
    )
}

private fun dates(pattern: String) =
    SimpleDateFormat(pattern, Locale.US).apply { timeZone = TimeZone.getTimeZone("GMT") }

private fun time(date: String): Double? = try {
    dates("EEE, dd MMM yyyy HH:mm:ss zzz").parse(date.replace('-', ' '))?.time?.toDouble()
} catch (_: ParseException) {
    null
}

/** The `Set-Cookie` line of [cookie] for a page of [host], or `null` when no page there can set it. */
private fun line(cookie: NewCookie, host: String): String? {
    val site = cookie.domain?.lowercase()?.removePrefix(".")
    if (cookie.name.isEmpty() || '=' in cookie.name || !cookie.name.isPlain ||
        !cookie.value.isPlain
    ) {
        return null
    }
    if (cookie.path?.let { it.startsWith("/") && it.isPlain } == false) return null
    if (site != null && ('.' !in site || (host != site && !host.endsWith(".$site")))) return null
    return listOfNotNull(
        "${cookie.name}=${cookie.value}",
        "Path=${cookie.path ?: "/"}",
        site?.let { "Domain=$it" },
        cookie.expiresAt?.let {
            "Expires=" + dates("EEE, dd MMM yyyy HH:mm:ss 'GMT'").format(Date(it.toLong()))
        },
        "Secure".takeIf { cookie.secure == true },
        "HttpOnly".takeIf { cookie.httpOnly == true }
    ).joinToString("; ")
}

private val String.isPlain get() = all { it in '!'..'~' && it != ';' }
