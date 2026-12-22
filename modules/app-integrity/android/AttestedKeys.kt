package io.github.hyodotdev.crosstive.appintegrity

import android.os.Build
import android.security.KeyStoreException
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.security.keystore.StrongBoxUnavailableException
import java.security.GeneralSecurityException
import java.security.InvalidKeyException
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.PrivateKey
import java.security.ProviderException
import java.security.Signature
import java.security.cert.Certificate
import java.security.spec.ECGenParameterSpec

/** Keys of the Android Keystore whose certificates tell about the device and the app. */
internal object AttestedKeys {
    private const val STORE = "AndroidKeyStore"

    /** Returns the certificates of a new key, its own first. */
    fun create(id: String, challenge: ByteArray): List<Certificate> = reporting {
        try {
            generate(id, challenge, strongBox = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P)
        } catch (error: ProviderException) {
            // Few devices have the separate chip.
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P ||
                error !is StrongBoxUnavailableException
            ) {
                throw error
            }
            generate(id, challenge, strongBox = false)
        }
        store().getCertificateChain(alias(id)).toList()
    }

    fun sign(id: String, data: ByteArray): ByteArray = reporting {
        val key = store().getKey(alias(id), null) as? PrivateKey ?: throw AppIntegrityError.InvalidKey()
        Signature.getInstance("SHA256withECDSA").run {
            initSign(key)
            update(data)
            sign()
        }
    }

    private fun generate(id: String, challenge: ByteArray, strongBox: Boolean) {
        val spec = KeyGenParameterSpec.Builder(alias(id), KeyProperties.PURPOSE_SIGN)
            .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
            .setDigests(KeyProperties.DIGEST_SHA256)
            .setAttestationChallenge(challenge)
        if (strongBox && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) spec.setIsStrongBoxBacked(true)
        KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, STORE).run {
            initialize(spec.build())
            generateKeyPair()
        }
    }

    private fun store(): KeyStore = KeyStore.getInstance(STORE).apply { load(null) }

    /** Apart from the keys the app makes itself. */
    private fun alias(id: String) = "crosstive.app-integrity.$id"

    private fun <T> reporting(action: () -> T): T = try {
        action()
    } catch (error: InvalidKeyException) {
        throw AppIntegrityError.InvalidKey()
    } catch (error: GeneralSecurityException) {
        throw error.toModuleError()
    } catch (error: ProviderException) {
        throw error.toModuleError()
    }

    private fun Exception.toModuleError(): AppIntegrityError {
        // From Android 12 on, a device fetches the keys that sign its certificates.
        val offline = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            (cause as? KeyStoreException)?.isTransientFailure == true
        return if (offline) {
            AppIntegrityError.TryLater()
        } else {
            AppIntegrityError.Failed(
                (cause ?: this).toString()
            )
        }
    }
}
