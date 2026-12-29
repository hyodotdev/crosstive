package io.github.hyodotdev.crosstive.appintegrity

import android.content.pm.PackageManager
import android.util.Base64
import com.google.android.gms.tasks.Task
import com.google.android.play.core.integrity.IntegrityManagerFactory
import com.google.android.play.core.integrity.StandardIntegrityException
import com.google.android.play.core.integrity.StandardIntegrityManager
import com.google.android.play.core.integrity.StandardIntegrityManager.PrepareIntegrityTokenRequest
import com.google.android.play.core.integrity.StandardIntegrityManager.StandardIntegrityTokenProvider
import com.google.android.play.core.integrity.StandardIntegrityManager.StandardIntegrityTokenRequest
import com.google.android.play.core.integrity.model.StandardIntegrityErrorCode
import io.github.hyodotdev.crosstive.Crosstive
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the AppIntegrity module. */
class AppIntegrityModule : AppIntegritySpec {
    /** Google Play, ready for tokens of one project. */
    private class Prepared(val project: Long, val provider: StandardIntegrityTokenProvider)

    private val manager: StandardIntegrityManager by lazy {
        IntegrityManagerFactory.createStandard(Crosstive.applicationContext)
    }

    /** Held while Google Play gets ready, so a token asked for meanwhile waits. */
    private val preparing = Mutex()
    private var prepared: Prepared? = null

    override fun isAvailable(): Boolean = try {
        Crosstive.applicationContext.packageManager.getApplicationInfo("com.android.vending", 0).enabled
    } catch (error: PackageManager.NameNotFoundException) {
        false
    }

    override suspend fun prepareAndroid(cloudProjectNumber: String) {
        val project = cloudProjectNumber.toLongOrNull()
            ?: throw AppIntegrityError.InvalidInput(
                "`$cloudProjectNumber` is not the number of a Google Cloud project."
            )
        prepare(project)
    }

    override suspend fun tokenAndroid(requestHash: String): String {
        val ready = preparing.withLock { prepared } ?: throw AppIntegrityError.NotPrepared()
        return try {
            ready.token(requestHash)
        } catch (error: StandardIntegrityException) {
            if (error.errorCode != StandardIntegrityErrorCode.INTEGRITY_TOKEN_PROVIDER_INVALID) {
                throw error.toModuleError()
            }
            // What was prepared does not last forever.
            val again = prepare(ready.project, instead = ready)
            try {
                again.token(requestHash)
            } catch (error: StandardIntegrityException) {
                throw error.toModuleError()
            }
        }
    }

    override suspend fun createKeyAndroid(keyId: String, challenge: ByteArray): List<String> =
        withContext(Dispatchers.IO) {
            AttestedKeys.create(keyId, challenge).map { it.encoded.base64() }
        }

    override suspend fun signAndroid(keyId: String, data: ByteArray): String =
        withContext(Dispatchers.IO) { AttestedKeys.sign(keyId, data).base64() }

    /** Prepares again only while [instead] is what is prepared, since calls that expire together all ask. */
    private suspend fun prepare(project: Long, instead: Prepared? = null): Prepared {
        val request = PrepareIntegrityTokenRequest.builder().setCloudProjectNumber(project).build()
        try {
            return preparing.withLock {
                prepared.takeIf { instead != null && it !== instead }
                    ?: Prepared(project, manager.prepareIntegrityToken(request).result())
                        .also { prepared = it }
            }
        } catch (error: StandardIntegrityException) {
            throw error.toModuleError()
        }
    }

    private suspend fun Prepared.token(requestHash: String): String {
        val request = StandardIntegrityTokenRequest.builder().setRequestHash(requestHash).build()
        return provider.request(request).result().token()
    }
}

private fun ByteArray.base64(): String = Base64.encodeToString(this, Base64.NO_WRAP)

private suspend fun <T> Task<T>.result(): T = suspendCancellableCoroutine { continuation ->
    addOnSuccessListener { continuation.resume(it) }
    addOnFailureListener { continuation.resumeWithException(it) }
}

private fun StandardIntegrityException.toModuleError(): AppIntegrityError = when (errorCode) {
    StandardIntegrityErrorCode.API_NOT_AVAILABLE,
    StandardIntegrityErrorCode.PLAY_STORE_NOT_FOUND,
    StandardIntegrityErrorCode.PLAY_SERVICES_NOT_FOUND,
    StandardIntegrityErrorCode.CANNOT_BIND_TO_SERVICE,
    StandardIntegrityErrorCode.PLAY_STORE_VERSION_OUTDATED,
    StandardIntegrityErrorCode.PLAY_SERVICES_VERSION_OUTDATED -> AppIntegrityError.PlayUnavailable()

    StandardIntegrityErrorCode.NETWORK_ERROR,
    StandardIntegrityErrorCode.TOO_MANY_REQUESTS,
    StandardIntegrityErrorCode.GOOGLE_SERVER_UNAVAILABLE,
    StandardIntegrityErrorCode.CLIENT_TRANSIENT_ERROR,
    StandardIntegrityErrorCode.INTERNAL_ERROR -> AppIntegrityError.Network()

    else -> AppIntegrityError.Failed(message ?: "Google Play reported error $errorCode.")
}
