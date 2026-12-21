package io.github.hyodotdev.crosstive.speech

import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice as EngineVoice
import io.github.hyodotdev.crosstive.Crosstive
import java.util.Locale
import java.util.UUID
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/** The Kotlin implementation of the Speech module. */
class SpeechModule : SpeechSpec {
    private val context get() = Crosstive.applicationContext
    private val startedEvents = MutableSharedFlow<Utterance>(extraBufferCapacity = 64)
    private val wordEvents = MutableSharedFlow<SpokenWord>(extraBufferCapacity = 64)
    private val finishedEvents = MutableSharedFlow<Utterance>(extraBufferCapacity = 64)
    private val stoppedEvents = MutableSharedFlow<Utterance>(extraBufferCapacity = 64)
    private val failedEvents = MutableSharedFlow<SpeechFailure>(extraBufferCapacity = 64)

    /**
     * Held for every call to the engine. Voice, rate, and pitch are engine-wide settings that
     * `speak` copies into each request, so setting them and queuing happen as one step and a
     * queued text keeps its own options.
     */
    private val engineLock = Mutex()

    /** Created at the first call that needs it. Guarded by [engineLock]. */
    private var engine: TextToSpeech? = null

    /** What the engine's voice was last set from, so an unchanged voice is not loaded again. */
    private var appliedVoice: String? = null

    /** The ids `speak` returned that the engine has not finished, in order. */
    private val queue = ArrayDeque<String>()

    override suspend fun speak(text: String, options: SpeechOptions): String {
        check(text, options)
        return engineLock.withLock {
            val tts = engine() ?: throw SpeechError.Unavailable()
            withContext(Dispatchers.IO) { enqueue(tts, text, options) }
        }
    }

    private fun enqueue(tts: TextToSpeech, text: String, options: SpeechOptions): String {
        useVoice(tts, options)
        tts.setSpeechRate((options.rate ?: 1.0).toFloat())
        tts.setPitch((options.pitch ?: 1.0).toFloat())
        val interrupt = options.interrupt == true
        if (interrupt) drop().forEach { stoppedEvents.tryEmit(Utterance(it)) }
        val id = UUID.randomUUID().toString()
        val params = Bundle().apply {
            putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, (options.volume ?: 1.0).toFloat())
        }
        add(id)
        val mode = if (interrupt) TextToSpeech.QUEUE_FLUSH else TextToSpeech.QUEUE_ADD
        if (tts.speak(text, mode, params, id) != TextToSpeech.SUCCESS) {
            // The engine's process is gone with everything queued; the next call connects again.
            val gone = drop()
            discard()
            gone.forEach { failedEvents.tryEmit(SpeechFailure(it, "The speech engine stopped working.")) }
        }
        return id
    }

    /** Sets the voice the options name, the language's voice, or the engine's own default. */
    private fun useVoice(tts: TextToSpeech, options: SpeechOptions) {
        val wanted = options.voice?.let { "voice:$it" }
            ?: options.language?.let { "language:$it" }
            ?: "default"
        if (wanted == appliedVoice) return
        appliedVoice = null
        val set = when {
            options.voice != null -> {
                val voice = tts.voices.orEmpty().firstOrNull { it.name == options.voice && installed(it) }
                voice != null && tts.setVoice(voice) == TextToSpeech.SUCCESS
            }

            options.language != null -> {
                val locale = Locale.forLanguageTag(options.language)
                locale.language.isNotEmpty() && tts.setLanguage(locale) >= TextToSpeech.LANG_AVAILABLE
            }

            else -> tts.defaultVoice?.let { tts.setVoice(it) == TextToSpeech.SUCCESS }
                ?: (tts.setLanguage(Locale.getDefault()) >= TextToSpeech.LANG_AVAILABLE)
        }
        if (!set) throw SpeechError.VoiceNotFound()
        appliedVoice = wanted
    }

    override suspend fun stop() {
        engineLock.withLock {
            val gone = drop()
            withContext(Dispatchers.IO) { engine?.stop() }
            gone.forEach { stoppedEvents.tryEmit(Utterance(it)) }
        }
    }

    /** The engine cannot hold its place, so this stops, as the spec says. */
    override suspend fun pause(): Boolean {
        stop()
        return false
    }

    override suspend fun resume(): Boolean = false

    override suspend fun speaking(): Boolean = synchronized(queue) { queue.isNotEmpty() }

    override suspend fun voices(): List<Voice> = engineLock.withLock {
        val tts = engine() ?: return@withLock emptyList()
        withContext(Dispatchers.IO) {
            tts.voices.orEmpty()
                .filter(::installed)
                .map { voice ->
                    Voice(
                        id = voice.name,
                        name = voice.name,
                        language = voice.locale.toLanguageTag(),
                        quality = when {
                            voice.quality >= EngineVoice.QUALITY_VERY_HIGH -> VoiceQuality.PREMIUM
                            voice.quality >= EngineVoice.QUALITY_HIGH -> VoiceQuality.ENHANCED
                            else -> VoiceQuality.DEFAULT
                        },
                        needsNetwork = voice.isNetworkConnectionRequired
                    )
                }
                .sortedWith(compareBy({ it.language }, { it.name }))
        }
    }

    override fun started(): Flow<Utterance> = startedEvents

    override fun wordReached(): Flow<SpokenWord> = wordEvents

    override fun finished(): Flow<Utterance> = finishedEvents

    override fun stopped(): Flow<Utterance> = stoppedEvents

    override fun failed(): Flow<SpeechFailure> = failedEvents

    /** The next JavaScript starts with an empty queue and a fresh connection to the engine. */
    override fun javaScriptStopped() {
        Crosstive.scope.launch {
            engineLock.withLock {
                drop()
                discard()
            }
        }
    }

    /** The engine, connected; `null` when the device has none or it did not start. */
    private suspend fun engine(): TextToSpeech? {
        engine?.let { return it }
        val ready = CompletableDeferred<Boolean>()
        val tts = withContext(Dispatchers.Main) {
            TextToSpeech(context) { status -> ready.complete(status == TextToSpeech.SUCCESS) }
        }
        if (withTimeoutOrNull(START_TIMEOUT_MS) { ready.await() } != true) {
            tts.shutdown()
            return null
        }
        tts.setAudioAttributes(ATTRIBUTES)
        tts.setOnUtteranceProgressListener(progress)
        engine = tts
        return tts
    }

    private fun discard() {
        engine?.shutdown()
        engine = null
        appliedVoice = null
    }

    private fun add(id: String) = synchronized(queue) {
        if (queue.isEmpty()) holdFocus(true)
        queue.addLast(id)
    }

    /** Removes [id], and returns whether it was still waiting. */
    private fun remove(id: String?): Boolean = synchronized(queue) {
        queue.remove(id).also { if (it && queue.isEmpty()) holdFocus(false) }
    }

    /** Empties the queue, and returns what it held. */
    private fun drop(): List<String> = synchronized(queue) {
        queue.toList().also {
            queue.clear()
            if (it.isNotEmpty()) holdFocus(false)
        }
    }

    private fun waiting(id: String?): Boolean = synchronized(queue) { id in queue }

    /** Lowers other apps' sound while the queue holds something, as iOS does. */
    private fun holdFocus(hold: Boolean) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val audio = context.getSystemService(AudioManager::class.java) ?: return
        if (hold) audio.requestAudioFocus(Focus.request) else audio.abandonAudioFocusRequest(Focus.request)
    }

    /** Runs on the engine's binder thread, in the order the engine reports. */
    private val progress = object : UtteranceProgressListener() {
        override fun onStart(utteranceId: String?) {
            if (utteranceId != null && waiting(utteranceId)) startedEvents.tryEmit(Utterance(utteranceId))
        }

        override fun onDone(utteranceId: String?) {
            if (utteranceId != null && remove(utteranceId)) finishedEvents.tryEmit(Utterance(utteranceId))
        }

        override fun onStop(utteranceId: String?, interrupted: Boolean) {
            if (utteranceId != null && remove(utteranceId)) stoppedEvents.tryEmit(Utterance(utteranceId))
        }

        override fun onError(utteranceId: String?, errorCode: Int) {
            if (utteranceId != null && remove(utteranceId)) {
                failedEvents.tryEmit(SpeechFailure(utteranceId, failure(errorCode)))
            }
        }

        @Deprecated("The engine calls onError(String, Int) instead.")
        override fun onError(utteranceId: String?) = onError(utteranceId, TextToSpeech.ERROR)

        // Since Android 8. Java counts UTF-16 units, as JavaScript does; `end` is exclusive.
        override fun onRangeStart(utteranceId: String?, start: Int, end: Int, frame: Int) {
            if (utteranceId == null || end <= start || start < 0 || !waiting(utteranceId)) return
            wordEvents.tryEmit(SpokenWord(utteranceId, start.toUInt(), (end - start).toUInt()))
        }
    }

    /** Created only from Android 8, where the class exists. */
    private object Focus {
        val request: AudioFocusRequest =
            AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
                .setAudioAttributes(ATTRIBUTES)
                .build()
    }

    private companion object {
        /** How long a speech engine may take to start, such as one that updates itself. */
        const val START_TIMEOUT_MS = 15_000L

        /** Read-aloud content, at the media volume. */
        val ATTRIBUTES: AudioAttributes = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build()

        fun installed(voice: EngineVoice): Boolean =
            TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED !in voice.features.orEmpty()

        /** Checked the same way on every platform, before anything is queued. */
        fun check(text: String, options: SpeechOptions) {
            if (text.isBlank()) throw SpeechError.InvalidInput("`text` has nothing to read.")
            val limit = TextToSpeech.getMaxSpeechInputLength()
            if (text.length > limit) {
                throw SpeechError.InvalidInput("`text` is longer than the $limit characters Android reads.")
            }
            range("rate", options.rate, 0.1, 4.0)
            range("pitch", options.pitch, 0.5, 2.0)
            range("volume", options.volume, 0.0, 1.0)
        }

        fun range(name: String, value: Double?, low: Double, high: Double) {
            if (value == null || value in low..high) return
            throw SpeechError.InvalidInput("`$name` must be from $low to $high, not $value.")
        }

        fun failure(code: Int): String = when (code) {
            TextToSpeech.ERROR_SYNTHESIS -> "The engine could not read the text."
            TextToSpeech.ERROR_SERVICE -> "The speech engine failed."
            TextToSpeech.ERROR_OUTPUT -> "The device could not play the speech."
            TextToSpeech.ERROR_NETWORK -> "The voice needs the network, and the connection failed."
            TextToSpeech.ERROR_NETWORK_TIMEOUT -> "The voice needs the network, which did not answer in time."
            TextToSpeech.ERROR_INVALID_REQUEST -> "The engine refused the text."
            TextToSpeech.ERROR_NOT_INSTALLED_YET -> "The voice is still downloading."
            else -> "The speech engine failed with code $code."
        }
    }
}
