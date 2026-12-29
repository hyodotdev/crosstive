package io.github.hyodotdev.crosstive.naverlogin

import android.content.Context
import com.navercorp.nid.NidOAuth
import com.navercorp.nid.core.data.datastore.NidOAuthInitializingCallback
import com.navercorp.nid.oauth.domain.vo.LoginResult
import com.navercorp.nid.oauth.domain.vo.NidScope
import com.navercorp.nid.oauth.util.NidLoginCallback
import com.navercorp.nid.oauth.util.NidOAuthCallback
import com.navercorp.nid.profile.domain.vo.NidProfile
import com.navercorp.nid.profile.util.NidProfileCallback
import io.github.hyodotdev.crosstive.Crosstive
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the NaverLogin module. */
class NaverLoginModule : NaverLoginSpec {
    private val context get() = Crosstive.applicationContext

    /** Remembers a sign-out. Naver's web page keeps its own session, so the next sign-in asks again. */
    private val state get() = context.getSharedPreferences("crosstive-naver-login", Context.MODE_PRIVATE)

    private val starting = Mutex()
    private var started = false

    /** Held while a sign-in is open. */
    private val open = Mutex()

    override suspend fun signIn(): NaverToken? {
        start()
        if (!open.tryLock()) throw NaverLoginError.Busy()
        try {
            val result = show() ?: return null
            state.edit().remove(SIGNED_OUT).apply()
            return NaverToken(
                accessToken = result.accessToken,
                idToken = result.idToken?.rawValue,
                accessTokenExpiresAt = expiresAt(result.accessToken)
            )
        } finally {
            NidOAuth.oauthLoginCallback = null
            open.unlock()
        }
    }

    override suspend fun profile(): NaverProfile {
        val token = token()
        val profile = suspendCancellableCoroutine { continuation ->
            NidOAuth.getUserProfile(
                token,
                object : NidProfileCallback<NidProfile> {
                    override fun onSuccess(result: NidProfile) = continuation.resume(result.profile)

                    override fun onFailure(errorCode: String, errorDesc: String) =
                        continuation.resumeWithException(NaverLoginError.Failed(errorCode, errorDesc))
                }
            )
        }

        fun String.orNull() = ifEmpty { null }
        return NaverProfile(
            id = profile.id,
            name = profile.name.orNull(),
            nickname = profile.nickname.orNull(),
            email = profile.email.orNull(),
            profileImageUrl = profile.profileImage.orNull(),
            phoneNumber = profile.mobile.orNull(),
            gender = profile.gender.orNull(),
            age = profile.age.orNull(),
            birthyear = profile.birthYear.orNull(),
            birthday = profile.birthday.orNull()
        )
    }

    override suspend fun signOut() {
        start()
        finished { NidOAuth.logout(it) }
        state.edit().putBoolean(SIGNED_OUT, true).apply()
    }

    override suspend fun unlink() {
        token()
        // The SDK deletes the tokens once Naver has revoked them.
        finished { NidOAuth.disconnect(it) }
        state.edit().putBoolean(SIGNED_OUT, true).apply()
    }

    /** Gives the SDK the client ID once, and waits until it has read its stored tokens. */
    private suspend fun start() = starting.withLock {
        if (started) return@withLock
        val id = context.resources.getIdentifier("naver_client_id", "string", context.packageName)
        val clientId = if (id == 0) "" else context.getString(id)
        if (clientId.isBlank()) throw NaverLoginError.NotConfigured()
        val name = context.applicationInfo.loadLabel(context.packageManager).toString()
        withContext(Dispatchers.Main) {
            suspendCancellableCoroutine { continuation ->
                NidOAuth.initialize(
                    context,
                    clientId,
                    name,
                    callback = object : NidOAuthInitializingCallback {
                        override fun onSuccess() = continuation.resume(Unit)

                        override fun onFailure(e: Exception) =
                            continuation.resumeWithException(NaverLoginError.Failed(null, e.toString()))
                    }
                )
            }
        }
        started = true
    }

    /** Opens the Naver app or Naver's web page, and returns `null` when the user closed it. */
    private suspend fun show(): LoginResult? = withContext(Dispatchers.Main) {
        val activity = Crosstive.currentActivity ?: throw NaverLoginError.Busy()
        NidOAuth.isRequiredCustomTabsReAuth = state.getBoolean(SIGNED_OUT, false)
        suspendCancellableCoroutine<LoginResult?> { continuation ->
            NidOAuth.requestLogin(
                activity,
                object : NidLoginCallback {
                    override fun onSuccess(result: LoginResult) {
                        if (continuation.isActive) continuation.resume(result)
                    }

                    override fun onFailure(errorCode: String, errorDesc: String) {
                        if (!continuation.isActive) return
                        if (errorCode in CLOSED) {
                            continuation.resume(null)
                        } else {
                            continuation.resumeWithException(NaverLoginError.Failed(errorCode, errorDesc))
                        }
                    }
                },
                setOf(NidScope.Profile, NidScope.OpenID)
            )
        }
    }

    /** When the token ends. The SDK's store shows a new token a moment after the sign-in. */
    private suspend fun expiresAt(token: String): Double {
        repeat(20) {
            if (NidOAuth.getAccessToken() == token) return NidOAuth.getExpiresAt() * 1000.0
            delay(50)
        }
        // Naver's access tokens last an hour.
        return System.currentTimeMillis() + 3_600_000.0
    }

    private suspend fun token(): String {
        start()
        // The SDK returns nothing for a token that has expired.
        return NidOAuth.getAccessToken()?.ifEmpty { null } ?: throw NaverLoginError.NotSignedIn()
    }

    private suspend fun finished(call: (NidOAuthCallback) -> Unit) =
        suspendCancellableCoroutine { continuation ->
            call(object : NidOAuthCallback {
                override fun onSuccess() = continuation.resume(Unit)

                override fun onFailure(errorCode: String, errorDesc: String) =
                    continuation.resumeWithException(NaverLoginError.Failed(errorCode, errorDesc))
            })
        }

    private companion object {
        const val SIGNED_OUT = "signed-out"

        /** The SDK's codes for a closed screen and for a refused consent. */
        val CLOSED = setOf("user_cancel", "access_denied")
    }
}
