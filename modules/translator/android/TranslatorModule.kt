package io.github.hyodotdev.crosstive.translator

import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import com.google.android.gms.tasks.Task
import com.google.mlkit.common.model.DownloadConditions
import com.google.mlkit.common.model.RemoteModelManager
import com.google.mlkit.nl.languageid.IdentifiedLanguage
import com.google.mlkit.nl.languageid.LanguageIdentification
import com.google.mlkit.nl.languageid.LanguageIdentificationOptions
import com.google.mlkit.nl.translate.TranslateLanguage
import com.google.mlkit.nl.translate.TranslateRemoteModel
import com.google.mlkit.nl.translate.Translation
import com.google.mlkit.nl.translate.Translator
import com.google.mlkit.nl.translate.TranslatorOptions
import io.github.hyodotdev.crosstive.Crosstive
import java.util.Collections
import java.util.Locale
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.suspendCancellableCoroutine

/** The Kotlin implementation of the Translator module. */
class TranslatorModule : TranslatorSpec {
    private val context get() = Crosstive.applicationContext

    /** The languages that are being downloaded. */
    private val downloading: MutableList<String> = Collections.synchronizedList(mutableListOf())

    override suspend fun translate(text: String, options: TranslateOptions?): String =
        translateAll(listOf(text), options).first()

    override suspend fun translateAll(texts: List<String>, options: TranslateOptions?): List<String> {
        if (texts.none { text -> text.any(Char::isLetter) }) return texts
        val from = options?.from
            ?: identify(texts.joinToString("\n")).firstOrNull()?.language
            ?: throw TranslatorError.UnknownLanguage()
        val to = options?.to ?: context.resources.configuration.locales[0].toLanguageTag()
        if (Tongue(from) == Tongue(to)) return texts
        return withTranslator(from, to) { translator ->
            download(translator, from, to)
            texts.map { translator.translate(it).result() }
        }
    }

    override suspend fun identify(text: String): List<LanguageGuess> {
        // ML Kit guesses at digits and signs too.
        if (text.none(Char::isLetter)) return emptyList()
        val options = LanguageIdentificationOptions.Builder().setConfidenceThreshold(LEAST_CONFIDENCE).build()
        return LanguageIdentification.getClient(options).use { client ->
            client.identifyPossibleLanguages(text).result()
                .filter { it.languageTag != UNKNOWN }
                .sortedByDescending(IdentifiedLanguage::getConfidence)
                .map { LanguageGuess(it.languageTag, it.confidence.toDouble()) }
        }
    }

    override suspend fun languages(): List<String> =
        TranslateLanguage.getAllLanguages().map { Locale.forLanguageTag(it).toLanguageTag() }.sorted()

    override suspend fun availability(from: String, to: String): TranslatorAvailability {
        val models = listOf(from, to).map { Tongue(it) }
        if (!models[1].canBeWritten || models.any { it.model == null }) {
            return TranslatorAvailability.UNSUPPORTED
        }
        val missing = models.mapNotNull { it.model }.filterNot { isDownloaded(it) }
        return when {
            missing.isEmpty() -> TranslatorAvailability.AVAILABLE
            missing.any { it in downloading } -> TranslatorAvailability.DOWNLOADING
            else -> TranslatorAvailability.DOWNLOADABLE
        }
    }

    override suspend fun prepare(from: String, to: String) =
        withTranslator(from, to) { download(it, from, to) }

    override suspend fun removeAndroid(language: String) {
        val model = Tongue(language).model ?: throw TranslatorError.UnsupportedLanguages()
        RemoteModelManager.getInstance().deleteDownloadedModel(remote(model)).result()
    }

    private suspend fun <T> withTranslator(from: String, to: String, work: suspend (Translator) -> T): T {
        val source = Tongue(from).model
        val target = Tongue(to).takeIf { it.canBeWritten }?.model
        if (source == null || target == null) throw TranslatorError.UnsupportedLanguages()
        val options = TranslatorOptions.Builder().setSourceLanguage(source).setTargetLanguage(target).build()
        return Translation.getClient(options).use { work(it) }
    }

    private suspend fun download(translator: Translator, from: String, to: String) {
        val missing = listOfNotNull(Tongue(from).model, Tongue(to).model).filterNot { isDownloaded(it) }
        if (missing.isEmpty()) return
        val isDownloaded = CompletableDeferred<Boolean>()
        // Without a connection ML Kit waits for one, which can take days.
        val connection = object : ConnectivityManager.NetworkCallback() {
            override fun onLost(network: Network) {
                isDownloaded.complete(false)
            }
        }
        val manager = context.getSystemService(ConnectivityManager::class.java)
        manager.registerDefaultNetworkCallback(connection)
        downloading += missing
        try {
            if (!manager.isOnline()) throw TranslatorError.NotDownloaded()
            translator.downloadModelIfNeeded(DownloadConditions.Builder().build())
                .addOnCompleteListener { isDownloaded.complete(it.isSuccessful) }
            if (!isDownloaded.await()) throw TranslatorError.NotDownloaded()
        } finally {
            missing.forEach(downloading::remove)
            manager.unregisterNetworkCallback(connection)
        }
    }

    private suspend fun isDownloaded(model: String): Boolean =
        RemoteModelManager.getInstance().isModelDownloaded(remote(model)).result()

    private fun remote(model: String) = TranslateRemoteModel.Builder(model).build()

    private fun ConnectivityManager.isOnline() = getNetworkCapabilities(activeNetwork)
        ?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true

    private suspend fun <T> Task<T>.result(): T = suspendCancellableCoroutine { continuation ->
        addOnSuccessListener { continuation.resume(it) }
        addOnFailureListener {
            continuation.resumeWithException(TranslatorError.Failed(it.message ?: it.toString()))
        }
    }

    private companion object {
        /** What ML Kit answers when it does not know. */
        const val UNKNOWN = "und"
        const val LEAST_CONFIDENCE = 0.01f
    }
}

/** What ML Kit makes of a language tag. */
internal data class Tongue(val model: String?, val language: String, val script: String) {
    /** Whether ML Kit can write it: it writes Chinese only with the simplified letters. */
    val canBeWritten get() = script != "Hant"

    companion object {
        operator fun invoke(tag: String): Tongue {
            val locale = Locale.forLanguageTag(tag)
            // Java and ML Kit write some languages with former codes.
            val language = when (val code = locale.language) {
                "in" -> "id"
                "iw" -> "he"
                "fil" -> "tl"
                "nb", "nn" -> "no"
                else -> code
            }
            val script = when {
                locale.script.isNotEmpty() -> locale.script
                language == "zh" -> if (locale.country in setOf("TW", "HK", "MO")) "Hant" else "Hans"
                else -> ""
            }
            return Tongue(TranslateLanguage.fromLanguageTag(language), language, script)
        }
    }
}
