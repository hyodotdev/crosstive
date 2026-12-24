package io.github.hyodotdev.crosstive.updates

import android.util.Base64
import com.facebook.react.modules.network.OkHttpClientProvider
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.security.DigestInputStream
import java.security.GeneralSecurityException
import java.security.KeyFactory
import java.security.MessageDigest
import java.security.Signature
import java.security.spec.X509EncodedKeySpec
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import okhttp3.CacheControl
import okhttp3.Request
import okhttp3.Response
import org.json.JSONException
import org.json.JSONObject

/** Asks the host for updates and gets their files, one after another. */
internal class Updater(
    private val settings: UpdateSettings,
    private val store: UpdateStore,
    private val report: (received: Long, total: Long) -> Unit
) {
    private val client by lazy {
        OkHttpClientProvider.createClient().newBuilder()
            .connectTimeout(30, TimeUnit.SECONDS)
            .readTimeout(60, TimeUnit.SECONDS)
            .build()
    }

    /** One download at a time; a second one finds that the first one has it. */
    private val downloads = Mutex()

    /** The newest update of the channel, when it should run. */
    suspend fun newest(): Manifest? = withContext(Dispatchers.IO) {
        // A debug build takes its JavaScript from Metro.
        if (!store.canRun) return@withContext null
        val channel = store.channel ?: settings.channel
        val address = "${settings.url}/$channel/android-${settings.runtime}.json"
        val text = answer(address) { response ->
            // Nothing was exported for this native code.
            if (response.code == 404) return@withContext null
            expect(response, address)
            response.body!!.string()
        }
        val update = verified(text)
        val isOurs = update.platform == "android" && update.runtime == settings.runtime
        if (!isOurs || update.channel != channel) {
            throw UpdatesError.Untrusted("$address holds an update for another app.")
        }
        update.takeIf(store::wants)
    }

    /** Gets the newest update and makes it the next to run. The second value tells whether it just came. */
    suspend fun downloadNewest(): Pair<Manifest, Boolean>? = downloads.withLock { getNewest() }

    private suspend fun getNewest(): Pair<Manifest, Boolean>? {
        while (true) {
            val turn = store.turn
            val update = newest() ?: return null
            if (store.isDownloaded(update)) return update to false
            val isNext = withContext(Dispatchers.IO) {
                get(update)
                storing { store.accept(update, turn) }
            }
            // Again when the app changed the channel meanwhile.
            if (isNext) return update to true
        }
    }

    /** Gets the files of [update] that the app lacks. */
    private fun get(update: Manifest) {
        val place = store.partial(update)
        val missing = update.files.filter { file ->
            if (file.path.startsWith("/") || ".." in file.path.split('/')) {
                throw UpdatesError.Untrusted("An update has a file at ${file.path}.")
            }
            val target = File(place, file.path)
            // From a download that was cut off.
            val isThere = target.isFile && target.inputStream().use { hash(it) } == file.sha256
            !isThere && storing {
                target.parentFile?.mkdirs()
                store.copies(file).none { open -> open()?.use { copy(it, target) } == file.sha256 }
            }
        }
        // Equal files are on the host once.
        val wanted = missing.groupBy { it.sha256 }
        val total = wanted.values.sumOf { it.first().size }
        var received = 0L
        var reported = 0L
        for ((sha256, files) in wanted) {
            val address = "${settings.url}/files/$sha256"
            val first = File(place, files.first().path)
            val found = answer(address) { response ->
                expect(response, address)
                storing { first.outputStream() }.use { output ->
                    hash(response.body!!.byteStream()) { buffer, count ->
                        storing { output.write(buffer, 0, count) }
                        received += count
                        val now = System.nanoTime()
                        if (now - reported >= BETWEEN_REPORTS) {
                            reported = now
                            report(received, total)
                        }
                    }
                }
            }
            if (found != sha256) {
                first.delete()
                throw UpdatesError.Untrusted("$address is not the file that was signed.")
            }
            storing { files.drop(1).forEach { first.copyTo(File(place, it.path), overwrite = true) } }
        }
        if (total > 0) report(received, total)
    }

    /** The update in the host's answer, when the app's key signed it. */
    private fun verified(text: String): Manifest {
        try {
            val envelope = JSONObject(text)
            val update = envelope.getString("update")
            val key = KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(settings.publicKey))
            val signature = Signature.getInstance("SHA256withECDSA").apply {
                initVerify(key)
                update(update.encodeToByteArray())
            }
            if (signature.verify(Base64.decode(envelope.getString("signature"), Base64.DEFAULT))) {
                return Manifest(update)
            }
        } catch (_: JSONException) {
            // Reported below, as the others.
        } catch (_: GeneralSecurityException) {
        } catch (_: IllegalArgumentException) {
        }
        throw UpdatesError.Untrusted(
            "The host's update is not signed with the key of `updates.publicKey`."
        )
    }

    private inline fun <T> answer(address: String, read: (Response) -> T): T {
        val request = Request.Builder().url(address).cacheControl(CacheControl.FORCE_NETWORK).build()
        return try {
            client.newCall(request).execute().use(read)
        } catch (error: IOException) {
            throw UpdatesError.Network(error.message ?: error.toString())
        }
    }

    private fun expect(response: Response, address: String) {
        if (!response.isSuccessful) {
            throw UpdatesError.Network("The host answered ${response.code} for $address.")
        }
    }

    private inline fun <T> storing(work: () -> T): T = try {
        work()
    } catch (error: IOException) {
        throw UpdatesError.Failed(error.message ?: error.toString())
    }

    private fun copy(input: InputStream, target: File): String =
        target.outputStream().use { output: OutputStream ->
            hash(input) { buffer, count -> output.write(buffer, 0, count) }
        }

    /** The SHA-256 of [input], each part of which goes to [take] too. */
    private inline fun hash(input: InputStream, take: (ByteArray, Int) -> Unit = { _, _ -> }): String {
        val stream = DigestInputStream(input, MessageDigest.getInstance("SHA-256"))
        val buffer = ByteArray(64 * 1024)
        while (true) {
            val count = stream.read(buffer)
            if (count < 0) break
            take(buffer, count)
        }
        return stream.messageDigest.digest().joinToString("") { "%02x".format(it) }
    }

    private companion object {
        /** In nanoseconds. */
        const val BETWEEN_REPORTS = 100_000_000L
    }
}
