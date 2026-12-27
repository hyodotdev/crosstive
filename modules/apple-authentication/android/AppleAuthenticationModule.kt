package io.github.hyodotdev.crosstive.appleauthentication

import android.net.Uri
import android.util.Base64
import io.github.hyodotdev.crosstive.Crosstive
import java.security.SecureRandom
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONException
import org.json.JSONObject

/** The Kotlin implementation of the AppleAuthentication module: Apple's web page in the browser. */
class AppleAuthenticationModule : AppleAuthenticationSpec {
    private val page = SignInPage()

    override suspend fun signIn(options: AppleSignInOptions): AppleCredential? {
        val setup = options.android ?: throw AppleAuthenticationError.NotConfigured(
            "Android needs `android` in the options of `signIn`: a Services ID, a return URL, and an app URL."
        )
        val appUrl = appUrl(setup)
        val state = ByteArray(32).also(SecureRandom()::nextBytes).let {
            Base64.encodeToString(it, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
        }
        // Apple allows the name and email only with `form_post`, so the answer goes to a server first.
        val authorize = Uri.parse(AUTHORIZE).buildUpon()
            .appendQueryParameter("client_id", setup.servicesId)
            .appendQueryParameter("redirect_uri", setup.returnUrl)
            .appendQueryParameter("response_type", "code id_token")
            .appendQueryParameter("response_mode", "form_post")
            .appendQueryParameter("scope", "name email")
            .appendQueryParameter("state", state)
            .apply { options.nonce?.let { appendQueryParameter("nonce", it) } }
            .build()
        val answer = withContext(Dispatchers.Main) { page.open(authorize, appUrl) } ?: return null
        return credential(answer, state, options.nonce)
    }

    override fun javaScriptStopped() {
        // Only the JavaScript that is gone waited for the page.
        Crosstive.scope.launch(Dispatchers.Main) { page.close() }
    }

    /** Checks the setup, where a mistake would otherwise only show on Apple's page or never. */
    private fun appUrl(setup: AppleWebSignIn): Uri {
        fun wrong(why: String): Nothing = throw AppleAuthenticationError.NotConfigured(why)
        if (setup.servicesId.isBlank()) wrong("`servicesId` is empty.")
        val back = Uri.parse(setup.returnUrl)
        if (back.scheme != "https" || back.host.isNullOrEmpty() || back.fragment != null) {
            wrong("`returnUrl` must be an https:// address without a #fragment: ${setup.returnUrl}")
        }
        val app = Uri.parse(setup.appUrl).normalizeScheme()
        if (app.scheme.isNullOrEmpty() || app.scheme == "https" || app.scheme == "http" || app.isOpaque) {
            wrong("`appUrl` must be a URL of the app's own scheme, such as myapp://apple: ${setup.appUrl}")
        }
        return app
    }

    /** Reads the fields Apple posted, which the server passed on in the query of [answer]. */
    private fun credential(answer: Uri, state: String, nonce: String?): AppleCredential? {
        fun field(name: String) = answer.getQueryParameter(name)?.ifEmpty { null }
        // Another page or app can open the app's URL too, but does not know the state.
        if (field("state") != state) {
            throw AppleAuthenticationError.Failed(
                if (field("state") == null) {
                    "The server passed on no `state`."
                } else {
                    "The answer belongs to another sign-in: its `state` differs."
                }
            )
        }
        field("error")?.let {
            if (it == "user_cancelled_authorize") return null
            throw AppleAuthenticationError.Failed("Apple refused the sign-in: $it")
        }
        val token = field("id_token")
            ?: throw AppleAuthenticationError.Failed("The server passed on no `id_token`.")
        val claims = claims(token)
            ?: throw AppleAuthenticationError.Failed(
                "The server passed on an unreadable `id_token`."
            )
        if (nonce != null && claims.text("nonce") != nonce) {
            throw AppleAuthenticationError.Failed(
                "The `id_token` was made for another sign-in: its nonce differs."
            )
        }
        val shared = field("user")?.let(::json)
        val name = shared?.optJSONObject("name")
        return AppleCredential(
            user = claims.text("sub")
                ?: throw AppleAuthenticationError.Failed("The `id_token` from the server names no user."),
            identityToken = token,
            authorizationCode = field("code"),
            email = shared?.text("email"),
            givenName = name?.text("firstName"),
            familyName = name?.text("lastName")
        )
    }

    /** What the token says. The app's server checks its signature. */
    private fun claims(token: String): JSONObject? = try {
        token.split('.').takeIf { it.size == 3 }
            ?.let { json(String(Base64.decode(it[1], Base64.URL_SAFE), Charsets.UTF_8)) }
    } catch (_: IllegalArgumentException) {
        null
    }

    private fun json(text: String): JSONObject? = try {
        JSONObject(text)
    } catch (_: JSONException) {
        null
    }

    private fun JSONObject.text(name: String): String? = (opt(name) as? String)?.ifEmpty { null }

    private companion object {
        const val AUTHORIZE = "https://appleid.apple.com/auth/authorize"
    }
}
