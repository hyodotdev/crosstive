package io.github.hyodotdev.crosstive.kakaologin

import android.app.Activity
import com.kakao.sdk.auth.AuthApiClient
import com.kakao.sdk.auth.model.OAuthToken
import com.kakao.sdk.auth.model.Prompt
import com.kakao.sdk.common.KakaoSdk
import com.kakao.sdk.common.model.ApiError
import com.kakao.sdk.common.model.AppsError
import com.kakao.sdk.common.model.AuthError
import com.kakao.sdk.common.model.AuthErrorCause
import com.kakao.sdk.common.model.ClientError
import com.kakao.sdk.common.model.ClientErrorCause
import com.kakao.sdk.common.model.KakaoSdkError
import com.kakao.sdk.user.UserApiClient
import com.kakao.sdk.user.model.AgeRange
import com.kakao.sdk.user.model.Gender
import com.kakao.sdk.user.model.User
import com.kakao.sdk.user.model.UserServiceTerms
import com.kakao.sdk.user.model.UserShippingAddress
import io.github.hyodotdev.crosstive.Crosstive
import kotlin.coroutines.cancellation.CancellationException
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the KakaoLogin module. */
class KakaoLoginModule : KakaoLoginSpec {
    private val client get() = UserApiClient.instance

    /** Held while a sign-in screen is open. */
    private val open = Mutex()

    override suspend fun signIn(options: KakaoSignInOptions): KakaoToken? = screen { activity ->
        val web = options.webOnly == true
        if (!web && client.isKakaoTalkLoginAvailable(activity)) {
            try {
                return@screen call<OAuthToken> {
                    client.loginWithKakaoTalk(
                        activity,
                        nonce = options.nonce,
                        serviceTerms = options.serviceTerms,
                        callback = it
                    )
                }
            } catch (error: KakaoSdkError) {
                // KakaoTalk has no account or could not sign in; the web page still can.
                if (cancelled(error)) throw error
            }
        }
        call<OAuthToken> {
            client.loginWithKakaoAccount(
                activity,
                prompts = if (web) listOf(Prompt.LOGIN) else null,
                nonce = options.nonce,
                serviceTerms = options.serviceTerms,
                callback = it
            )
        }
    }

    override suspend fun requestScopes(scopes: List<String>): KakaoToken? = screen { activity ->
        requireUser()
        call<OAuthToken> { client.loginWithNewScopes(activity, scopes, callback = it) }
    }

    override suspend fun profile(): KakaoProfile = guarded {
        requireUser()
        val user = call<User> { client.me(callback = it) }
        val id = user.id ?: throw KakaoLoginError.Failed(null, "Kakao returned no user id.")
        val account = user.kakaoAccount
        KakaoProfile(
            id = id.toString(),
            nickname = account?.profile?.nickname,
            profileImageUrl = account?.profile?.profileImageUrl,
            thumbnailImageUrl = account?.profile?.thumbnailImageUrl,
            email = account?.email,
            emailVerified = account?.isEmailVerified,
            name = account?.name,
            phoneNumber = account?.phoneNumber,
            gender = when (account?.gender) {
                Gender.MALE -> "male"
                Gender.FEMALE -> "female"
                else -> null
            },
            ageRange = when (val range = account?.ageRange) {
                null, AgeRange.UNKNOWN -> null
                AgeRange.AGE_90_ABOVE -> "90~"
                else -> range.name.removePrefix("AGE_").replace('_', '~')
            },
            birthyear = account?.birthyear,
            birthday = account?.birthday
        )
    }

    override suspend fun serviceTerms(): List<KakaoServiceTerm> = guarded {
        requireUser()
        val terms = call<UserServiceTerms> {
            client.serviceTerms(result = "app_service_terms", callback = it)
        }
        terms.serviceTerms.orEmpty().map {
            KakaoServiceTerm(
                tag = it.tag,
                required = it.required,
                agreed = it.agreed,
                agreedAt = it.agreedAt?.time?.toDouble()
            )
        }
    }

    override suspend fun shippingAddress(): KakaoShippingAddress? = guarded {
        requireUser()
        val found = call<UserShippingAddress> { client.shippingAddress(callback = it) }
        found.shippingAddress?.let {
            KakaoShippingAddress(
                id = it.id.toString(),
                name = it.name,
                isDefault = it.isDefault,
                receiverName = it.receiverName,
                receiverPhoneNumber = it.receiverPhoneNumber1,
                baseAddress = it.baseAddress,
                detailAddress = it.detailAddress,
                zoneNumber = it.zoneNumber
            )
        }
    }

    override suspend fun signOut() = guarded {
        configure()
        if (!AuthApiClient.instance.hasToken()) return@guarded
        // The SDK deletes the tokens even when Kakao's server does not answer.
        try {
            finish { client.logout(it) }
        } catch (_: KakaoSdkError) {
        } catch (_: java.io.IOException) {
        }
    }

    override suspend fun unlink() = guarded {
        requireUser()
        finish { client.unlink(it) }
    }

    /** Sets the SDK up once. It watches the app's lifecycle, so it starts on the main thread. */
    private suspend fun configure() = withContext(Dispatchers.Main) {
        if (KakaoSdk.isInitialized) return@withContext
        val context = Crosstive.applicationContext
        val id = context.resources.getIdentifier("kakao_app_key", "string", context.packageName)
        val key = if (id == 0) "" else context.getString(id)
        if (key.isEmpty()) throw KakaoLoginError.NotConfigured()
        KakaoSdk.init(context, key)
    }

    private suspend fun requireUser() {
        configure()
        if (!AuthApiClient.instance.hasToken()) throw KakaoLoginError.NotSignedIn()
    }

    /** Runs [work] and turns what the SDK throws into the module's errors. */
    private suspend fun <T> guarded(work: suspend () -> T): T = try {
        work()
    } catch (error: CancellationException) {
        throw error
    } catch (error: Exception) {
        throw failure(error)
    }

    /** Runs [work] as the only sign-in screen. Returns nothing when the user closed it. */
    private suspend fun screen(work: suspend (Activity) -> OAuthToken): KakaoToken? {
        if (!open.tryLock()) throw KakaoLoginError.Busy()
        try {
            val token = withContext(Dispatchers.Main) {
                configure()
                work(Crosstive.currentActivity ?: throw KakaoLoginError.Busy())
            }
            return KakaoToken(
                accessToken = token.accessToken,
                refreshToken = token.refreshToken,
                idToken = token.idToken,
                accessTokenExpiresAt = token.accessTokenExpiresAt.time.toDouble(),
                refreshTokenExpiresAt = token.refreshTokenExpiresAt.time.toDouble(),
                scopes = token.scopes.orEmpty()
            )
        } catch (error: CancellationException) {
            throw error
        } catch (error: Exception) {
            if (cancelled(error)) return null
            throw failure(error)
        } finally {
            open.unlock()
        }
    }

    /** Whether the user closed the screen or refused to agree. */
    private fun cancelled(error: Exception): Boolean =
        (error is ClientError && error.reason == ClientErrorCause.Cancelled) ||
            (error is AuthError && error.reason == AuthErrorCause.AccessDenied)

    private fun failure(error: Exception): KakaoLoginError = when {
        error is KakaoLoginError -> error

        error is KakaoSdkError && error.isInvalidTokenError() -> KakaoLoginError.NotSignedIn()

        error is ClientError && error.reason == ClientErrorCause.TokenNotFound ->
            KakaoLoginError.NotSignedIn()

        error is ClientError -> KakaoLoginError.Failed(error.reason.name, error.msg)

        error is AuthError -> KakaoLoginError.Failed(error.reason.name, error.msg)

        error is ApiError -> KakaoLoginError.Failed(error.reason.name, error.msg)

        error is AppsError -> KakaoLoginError.Failed(error.response.errorCode, error.msg)

        else -> KakaoLoginError.Failed(null, error.message ?: error.toString())
    }

    /** Waits for an SDK call that answers once with a value or an error. */
    private suspend fun <T : Any> call(start: ((T?, Throwable?) -> Unit) -> Unit): T =
        suspendCancellableCoroutine { continuation ->
            start { value, error ->
                if (!continuation.isActive) return@start
                if (value != null) {
                    continuation.resume(value)
                } else {
                    continuation.resumeWithException(
                        error ?: ClientError(ClientErrorCause.Unknown, "Kakao returned nothing.")
                    )
                }
            }
        }

    /** Waits for an SDK call that answers with an error or nothing. */
    private suspend fun finish(start: ((Throwable?) -> Unit) -> Unit) {
        call<Unit> { done -> start { error -> done(if (error == null) Unit else null, error) } }
    }
}
