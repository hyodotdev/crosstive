package io.github.hyodotdev.crosstive.googlesignin

import android.accounts.Account
import android.content.Context
import android.util.Base64
import androidx.core.content.edit
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.Credential
import androidx.credentials.CredentialManager
import androidx.credentials.GetCredentialRequest
import androidx.credentials.exceptions.ClearCredentialException
import androidx.credentials.exceptions.ClearCredentialProviderConfigurationException
import androidx.credentials.exceptions.ClearCredentialUnsupportedException
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.GetCredentialProviderConfigurationException
import androidx.credentials.exceptions.GetCredentialUnsupportedException
import androidx.credentials.exceptions.NoCredentialException
import com.google.android.gms.auth.api.identity.Identity
import com.google.android.gms.auth.api.identity.RevokeAccessRequest
import com.google.android.gms.common.api.ApiException
import com.google.android.gms.common.api.CommonStatusCodes
import com.google.android.gms.common.api.Scope
import com.google.android.gms.tasks.Task
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential
import com.google.android.libraries.identity.googleid.GoogleIdTokenParsingException
import io.github.hyodotdev.crosstive.Crosstive
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.withContext
import org.json.JSONException
import org.json.JSONObject

/** The Kotlin implementation of the GoogleSignIn module. */
class GoogleSignInModule : GoogleSignInSpec {
    private val context get() = Crosstive.applicationContext

    /** Keeps the email address `unlink` names the account by. */
    private val kept get() =
        context.getSharedPreferences("crosstive-google-sign-in", Context.MODE_PRIVATE)

    /** Held while Google's sheet is open. */
    private val open = Mutex()

    override suspend fun signIn(options: GoogleSignInOptions): GoogleUser? {
        val option = GetSignInWithGoogleOption.Builder(webClientId()).setNonce(options.nonce).build()
        val request = GetCredentialRequest.Builder().addCredentialOption(option).build()
        if (!open.tryLock()) throw GoogleSignInError.Busy()
        return try {
            withContext(Dispatchers.Main) {
                val activity = Crosstive.currentActivity ?: throw GoogleSignInError.Busy()
                user(CredentialManager.create(activity).getCredential(activity, request).credential)
            }.also { kept.edit { putString(ACCOUNT, it.email) } }
        } catch (_: GetCredentialCancellationException) {
            null
        } catch (_: GetCredentialProviderConfigurationException) {
            throw GoogleSignInError.Unavailable()
        } catch (_: GetCredentialUnsupportedException) {
            throw GoogleSignInError.Unavailable()
        } catch (_: NoCredentialException) {
            throw GoogleSignInError.Unavailable()
        } catch (error: GetCredentialException) {
            throw GoogleSignInError.Failed(error.message ?: error.type)
        } finally {
            open.unlock()
        }
    }

    override suspend fun signOut() {
        kept.edit { remove(ACCOUNT) }
        try {
            CredentialManager.create(context).clearCredentialState(ClearCredentialStateRequest())
        } catch (_: ClearCredentialProviderConfigurationException) {
            throw GoogleSignInError.Unavailable()
        } catch (_: ClearCredentialUnsupportedException) {
            throw GoogleSignInError.Unavailable()
        } catch (error: ClearCredentialException) {
            throw GoogleSignInError.Failed(error.message ?: error.type)
        }
    }

    override suspend fun unlink() {
        val email = kept.getString(ACCOUNT, null) ?: throw GoogleSignInError.NotSignedIn()
        val request = RevokeAccessRequest.builder()
            .setAccount(Account(email, "com.google"))
            .setScopes(listOf("openid", "email", "profile").map(::Scope))
            .build()
        try {
            Identity.getAuthorizationClient(context).revokeAccess(request).finish()
        } catch (error: ApiException) {
            throw when (error.statusCode) {
                CommonStatusCodes.NETWORK_ERROR -> GoogleSignInError.Network()

                CommonStatusCodes.API_NOT_CONNECTED -> GoogleSignInError.Unavailable()

                else -> GoogleSignInError.Failed(
                    error.message ?: CommonStatusCodes.getStatusCodeString(error.statusCode)
                )
            }
        }
        signOut()
    }

    private suspend fun Task<Void>.finish() = suspendCancellableCoroutine { continuation ->
        addOnSuccessListener { continuation.resume(Unit) }
        addOnFailureListener { continuation.resumeWithException(it) }
    }

    /** The app sets it as `google_web_client_id` in `android.values`. */
    private fun webClientId(): String {
        val id = context.resources.getIdentifier("google_web_client_id", "string", context.packageName)
        val text = if (id == 0) "" else context.getString(id)
        return text.ifBlank { throw GoogleSignInError.NotConfigured() }
    }

    private fun user(credential: Credential): GoogleUser {
        val google = when (credential.type) {
            GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL,
            GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_SIWG_CREDENTIAL -> try {
                GoogleIdTokenCredential.createFrom(credential.data)
            } catch (error: GoogleIdTokenParsingException) {
                throw GoogleSignInError.Failed(error.toString())
            }

            else -> throw GoogleSignInError.Failed("Google returned a ${credential.type}, not an ID token.")
        }
        // The credential's own `id` is the email address, which can change.
        val claims = claims(google.idToken)
        return GoogleUser(
            id = claims.getString("sub"),
            idToken = google.idToken,
            email = if (claims.isNull("email")) null else claims.getString("email"),
            name = google.displayName,
            givenName = google.givenName,
            familyName = google.familyName,
            profileImageUrl = google.profilePictureUri?.toString()
        )
    }

    /** What the ID token says. The server verifies it; the app only reads who it names. */
    private fun claims(idToken: String): JSONObject = try {
        val payload = idToken.split('.')[1]
        JSONObject(Base64.decode(payload, Base64.URL_SAFE).decodeToString()).also { it.getString("sub") }
    } catch (_: IndexOutOfBoundsException) {
        throw GoogleSignInError.Failed("Google's ID token could not be read.")
    } catch (_: IllegalArgumentException) {
        throw GoogleSignInError.Failed("Google's ID token could not be read.")
    } catch (_: JSONException) {
        throw GoogleSignInError.Failed("Google's ID token could not be read.")
    }

    private companion object {
        const val ACCOUNT = "account"
    }
}
