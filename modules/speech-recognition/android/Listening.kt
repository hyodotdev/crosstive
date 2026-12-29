package io.github.hyodotdev.crosstive.speechrecognition

import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import io.github.hyodotdev.crosstive.Crosstive
import kotlinx.coroutines.CompletableDeferred

/** One `listen`. The recognizer wants everything on the main thread. */
internal class Listening(
    context: Context,
    private val options: ListenOptions?,
    /** Its place among all calls. */
    val call: Long,
    private val report: (String) -> Unit
) : RecognitionListener {
    private val recognizer = when {
        options?.onDevice != true -> SpeechRecognizer.createSpeechRecognizer(context)

        Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
            SpeechRecognizer.isOnDeviceRecognitionAvailable(context) ->
            SpeechRecognizer.createOnDeviceSpeechRecognizer(context)

        else -> throw SpeechRecognitionError.UnsupportedLanguage()
    }
    private val done = CompletableDeferred<String>()

    /** What earlier rounds of a continuous `listen` heard. */
    private var settled = ""
    private var latest = ""
    private var stopped = false

    suspend fun run(): String {
        recognizer.setRecognitionListener(this)
        recognizer.startListening(options.toIntent())
        try {
            return done.await()
        } finally {
            recognizer.destroy()
        }
    }

    fun stop() {
        stopped = true
        recognizer.stopListening()
    }

    fun cancel() {
        done.cancel()
    }

    override fun onPartialResults(results: Bundle) = hear(results)

    override fun onResults(results: Bundle) {
        hear(results)
        next()
    }

    override fun onError(error: Int) {
        when (error) {
            // Nothing was said, or nothing more.
            SpeechRecognizer.ERROR_NO_MATCH, SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> next()

            // Stopping before the first sound is reported as this.
            SpeechRecognizer.ERROR_CLIENT ->
                if (stopped) next() else done.completeExceptionally(error.toModuleError())

            else -> done.completeExceptionally(error.toModuleError())
        }
    }

    /** The recognizer ends at each pause, so a continuous `listen` starts it again while the app is on screen. */
    private fun next() {
        settled = latest
        if (options?.continuous == true && !stopped && Crosstive.currentActivity != null) {
            recognizer.startListening(options.toIntent())
        } else {
            done.complete(settled)
        }
    }

    private fun hear(results: Bundle) {
        val text = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()
        if (text.isNullOrBlank()) return
        val all = if (settled.isEmpty()) text else "$settled $text"
        if (all == latest) return
        latest = all
        report(all)
    }

    override fun onReadyForSpeech(params: Bundle?) = Unit

    override fun onBeginningOfSpeech() = Unit

    override fun onRmsChanged(rmsdB: Float) = Unit

    override fun onBufferReceived(buffer: ByteArray?) = Unit

    override fun onEndOfSpeech() = Unit

    override fun onEvent(eventType: Int, params: Bundle?) = Unit
}

internal fun ListenOptions?.toIntent(): Intent =
    Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).also { intent ->
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
        this?.language?.let { intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, it) }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            // Capitals and punctuation, as on iOS.
            intent.putExtra(
                RecognizerIntent.EXTRA_ENABLE_FORMATTING,
                RecognizerIntent.FORMATTING_OPTIMIZE_QUALITY
            )
            this?.phrases?.let {
                intent.putStringArrayListExtra(RecognizerIntent.EXTRA_BIASING_STRINGS, ArrayList(it))
            }
        }
    }

private fun Int.toModuleError(): SpeechRecognitionError = when (this) {
    SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> SpeechRecognitionError.PermissionDenied()

    SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> SpeechRecognitionError.Busy()

    SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> SpeechRecognitionError.Network()

    SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED, SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE ->
        SpeechRecognitionError.UnsupportedLanguage()

    else -> SpeechRecognitionError.Failed("Android's recognizer reported error $this.")
}
