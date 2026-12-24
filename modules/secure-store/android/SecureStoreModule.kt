package io.github.hyodotdev.crosstive.securestore

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import io.github.hyodotdev.crosstive.Crosstive
import java.security.GeneralSecurityException
import java.security.KeyStore
import java.security.ProviderException
import javax.crypto.AEADBadTagException
import javax.crypto.BadPaddingException
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONException
import org.json.JSONObject

/** The Kotlin implementation of the SecureStore module. */
class SecureStoreModule : SecureStoreSpec {
    private val values: SharedPreferences by lazy { preferences("crosstive.secure-store") }
    private val keyStore: KeyStore by lazy { KeyStore.getInstance(KEY_STORE).apply { load(null) } }

    /** One operation at a time, so two first writes do not each make a key. */
    private val lock = Mutex()

    override suspend fun get(key: String): String? = locked { read(key) }

    override suspend fun set(key: String, value: String) = locked { write(key, value) }

    override suspend fun remove(key: String) = locked { values.change { remove(key) } }

    override suspend fun importFromExpo(key: String): String? = locked {
        val expo = preferences("SecureStore")
        val names = listOf("$EXPO_SERVICE-$key", key).filter(expo::contains)
        val value = read(key)
            ?: names.firstNotNullOfOrNull { name -> expo.getString(name, null)?.let(::decryptExpo) }
                ?.also { write(key, it) }
        // Only after the value is safe here, so one that cannot be read is not lost.
        if (value != null && names.isNotEmpty()) expo.change { names.forEach(::remove) }
        value
    }

    private fun read(key: String): String? {
        val parts = values.getString(key, null)?.split('.') ?: return null
        val secret = secret(KEY_ALIAS) ?: return null
        if (parts.size != 2) return null
        return decrypt(secret, iv = decode(parts[0]), tagBits = TAG_BITS, data = decode(parts[1]))
    }

    private fun write(key: String, value: String) {
        val cipher =
            Cipher.getInstance(CIPHER).apply { init(Cipher.ENCRYPT_MODE, secret(KEY_ALIAS) ?: newSecret()) }
        val data = cipher.doFinal(value.toByteArray())
        values.change { putString(key, "${encode(cipher.iv)}.${encode(data)}") }
    }

    /**
     * Reads an item in the format of expo-secure-store: JSON with the
     * ciphertext, the IV, and which of its Keystore keys encrypted it. One
     * that needs a biometric prompt is not readable here.
     */
    private fun decryptExpo(item: String): String? {
        val json = try {
            JSONObject(item)
        } catch (_: JSONException) {
            return null
        }
        if (json.optString("scheme") != "aes" || json.optBoolean("requireAuthentication")) return null
        val suffix = if (json.optBoolean("usesKeystoreSuffix")) ":keystoreUnauthenticated" else ""
        val secret = secret("$CIPHER:$EXPO_SERVICE$suffix") ?: return null
        return decrypt(
            secret,
            iv = decode(json.getString("iv")),
            tagBits = json.getInt("tlen"),
            data = decode(json.getString("ct"))
        )
    }

    /** The text, or `null` when another key encrypted it, as after a restored backup. */
    private fun decrypt(secret: SecretKey, iv: ByteArray, tagBits: Int, data: ByteArray): String? = try {
        Cipher.getInstance(CIPHER).run {
            init(Cipher.DECRYPT_MODE, secret, GCMParameterSpec(tagBits, iv))
            String(doFinal(data))
        }
    } catch (_: AEADBadTagException) {
        null
    } catch (_: BadPaddingException) {
        null
    }

    private fun secret(alias: String): SecretKey? = keyStore.getKey(alias, null) as? SecretKey

    private fun newSecret(): SecretKey =
        KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEY_STORE).run {
            init(
                KeyGenParameterSpec
                    .Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                    .setKeySize(256)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .build()
            )
            generateKey()
        }

    private fun SharedPreferences.change(edit: SharedPreferences.Editor.() -> Unit) {
        if (!edit().apply(edit).commit()) throw SecureStoreError.Failed("The value could not be written.")
    }

    private suspend fun <T> locked(work: () -> T): T = lock.withLock {
        withContext(Dispatchers.IO) {
            try {
                work()
            } catch (error: GeneralSecurityException) {
                throw SecureStoreError.Failed(error.toString())
            } catch (error: ProviderException) {
                // Such as a Keystore that cannot make the key.
                throw SecureStoreError.Failed(error.toString())
            }
        }
    }

    private fun preferences(name: String) =
        Crosstive.applicationContext.getSharedPreferences(name, Context.MODE_PRIVATE)

    private fun encode(bytes: ByteArray) = Base64.encodeToString(bytes, Base64.NO_WRAP)

    private fun decode(text: String) = Base64.decode(text, Base64.DEFAULT)

    private companion object {
        const val KEY_STORE = "AndroidKeyStore"
        const val KEY_ALIAS = "crosstive.secure-store"
        const val CIPHER = "AES/GCM/NoPadding"
        const val TAG_BITS = 128
        const val EXPO_SERVICE = "key_v1"
    }
}
