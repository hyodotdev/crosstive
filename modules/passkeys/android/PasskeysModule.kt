package io.github.hyodotdev.crosstive.passkeys

import android.app.Activity
import android.os.Build
import androidx.credentials.CreatePublicKeyCredentialRequest
import androidx.credentials.CreatePublicKeyCredentialResponse
import androidx.credentials.CredentialManager
import androidx.credentials.GetCredentialRequest
import androidx.credentials.GetPublicKeyCredentialOption
import androidx.credentials.PublicKeyCredential
import androidx.credentials.exceptions.CreateCredentialCancellationException
import androidx.credentials.exceptions.CreateCredentialException
import androidx.credentials.exceptions.CreateCredentialNoCreateOptionException
import androidx.credentials.exceptions.CreateCredentialProviderConfigurationException
import androidx.credentials.exceptions.CreateCredentialUnsupportedException
import androidx.credentials.exceptions.GetCredentialCancellationException
import androidx.credentials.exceptions.GetCredentialException
import androidx.credentials.exceptions.GetCredentialProviderConfigurationException
import androidx.credentials.exceptions.GetCredentialUnsupportedException
import androidx.credentials.exceptions.NoCredentialException
import androidx.credentials.exceptions.domerrors.InvalidStateError
import androidx.credentials.exceptions.publickeycredential.CreatePublicKeyCredentialDomException
import io.github.hyodotdev.crosstive.Crosstive
import io.github.hyodotdev.crosstive.Json
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.withContext
import org.json.JSONObject

/** The Kotlin implementation of the Passkeys module. */
class PasskeysModule : PasskeysSpec {
    /** Held while the system's sheet is open. */
    private val open = Mutex()

    override fun supported(): Boolean = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P

    override suspend fun create(options: Json): Json? = try {
        show { activity ->
            val request = valid { CreatePublicKeyCredentialRequest(text(options)) }
            val answer = CredentialManager.create(activity).createCredential(activity, request)
            json((answer as CreatePublicKeyCredentialResponse).registrationResponseJson)
        }
    } catch (_: CreateCredentialCancellationException) {
        null
    } catch (error: CreatePublicKeyCredentialDomException) {
        if (error.domError is InvalidStateError) throw PasskeysError.Exists()
        throw PasskeysError.Failed(error.message ?: error.domError.type)
    } catch (_: CreateCredentialProviderConfigurationException) {
        throw PasskeysError.Unavailable()
    } catch (_: CreateCredentialUnsupportedException) {
        throw PasskeysError.Unavailable()
    } catch (_: CreateCredentialNoCreateOptionException) {
        throw PasskeysError.Unavailable()
    } catch (error: CreateCredentialException) {
        throw PasskeysError.Failed(error.message ?: error.type)
    }

    override suspend fun get(options: Json): Json? = try {
        show { activity ->
            val option = valid { GetPublicKeyCredentialOption(text(options)) }
            val request = GetCredentialRequest(listOf(option))
            val answer = CredentialManager.create(activity).getCredential(activity, request)
            json((answer.credential as PublicKeyCredential).authenticationResponseJson)
        }
    } catch (_: GetCredentialCancellationException) {
        null
    } catch (_: NoCredentialException) {
        throw PasskeysError.NotFound()
    } catch (_: GetCredentialProviderConfigurationException) {
        throw PasskeysError.Unavailable()
    } catch (_: GetCredentialUnsupportedException) {
        throw PasskeysError.Unavailable()
    } catch (error: GetCredentialException) {
        throw PasskeysError.Failed(error.message ?: error.type)
    }

    /** Runs [sheet] over the app's screen, one at a time. */
    private suspend fun show(sheet: suspend (Activity) -> Json): Json {
        if (!supported()) throw PasskeysError.Unavailable()
        if (!open.tryLock()) throw PasskeysError.Busy()
        try {
            return withContext(Dispatchers.Main) {
                sheet(Crosstive.currentActivity ?: throw PasskeysError.Busy())
            }
        } finally {
            open.unlock()
        }
    }

    private fun text(options: Json): String {
        val fields = options.toAny() as? Map<*, *>
            ?: throw PasskeysError.InvalidOptions("The options are not an object.")
        // Android asks the user before it notices.
        if (fields["challenge"] !is String) {
            throw PasskeysError.InvalidOptions("The options have no challenge.")
        }
        return JSONObject(fields).toString()
    }

    /** Android checks the options while it builds the request. */
    private fun <T> valid(request: () -> T): T = try {
        request()
    } catch (error: IllegalArgumentException) {
        throw PasskeysError.InvalidOptions(error.message.orEmpty())
    }

    private fun json(text: String): Json = Json.from(JSONObject(text))
}
