package io.github.hyodotdev.crosstive.audio

import android.content.Context
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.media.AudioRecordingConfiguration
import android.media.AudioRecordingMonitor
import android.media.MediaRecorder
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import androidx.annotation.RequiresApi
import io.github.hyodotdev.crosstive.Broadcast
import io.github.hyodotdev.crosstive.Crosstive
import java.io.File
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.asExecutor
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** One recording, from its start to its file. */
internal class Recorder(
    context: Context,
    private val options: RecordingOptions?,
    private val progress: Broadcast<RecordingProgress>,
    private val interrupted: (RecordingInterruption) -> Unit
) {
    private val file = File(context.cacheDir, "recording-${System.currentTimeMillis()}.m4a")
    private val microphones = Microphones(context)
    private val recorder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
        MediaRecorder(context)
    } else {
        @Suppress("DEPRECATION")
        MediaRecorder()
    }
    private var silenced: AudioManager.AudioRecordingCallback? = null
    private val ticker: Job

    /** Milliseconds recorded before the last pause, and when it went on. */
    private var before = 0L
    private var since: Long? = null
    private var isEnded = false

    /** The file, or `null` when it holds no sound. */
    private var result: Recording? = null

    init {
        try {
            recorder.prepare(options?.quality ?: RecordingQuality.STANDARD)
            options?.microphone?.let { microphones.choose(it, recorder) }
            recorder.start()
            // The first answer is always 0.
            recorder.maxAmplitude
        } catch (error: Exception) {
            recorder.release()
            microphones.release()
            file.delete()
            throw AudioError.Failed(error.message ?: "The microphone did not start.")
        }
        since = SystemClock.elapsedRealtime()
        // Starts last: what ends the recording cancels it.
        ticker = Crosstive.scope.launch(start = CoroutineStart.LAZY) { report() }
        watch()
        ticker.start()
    }

    private fun MediaRecorder.prepare(quality: RecordingQuality) {
        setAudioSource(MediaRecorder.AudioSource.MIC)
        setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
        setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
        val (rate, bits) = when (quality) {
            RecordingQuality.VOICE -> 16_000 to 32_000
            RecordingQuality.STANDARD -> 44_100 to 96_000
            RecordingQuality.HIGH -> 48_000 to 256_000
        }
        setAudioSamplingRate(rate)
        setAudioEncodingBitRate(bits)
        setAudioChannels(if (quality == RecordingQuality.HIGH) 2 else 1)
        setOutputFile(file.absolutePath)
        prepare()
    }

    private suspend fun report() {
        while (true) {
            // Ends here once the recording did.
            delay(100)
            if (since == null) continue
            // The loudest sample since the last call, out of 16-bit full scale.
            val level = runCatching { recorder.maxAmplitude }.getOrDefault(0) / 32_767f
            progress.send(RecordingProgress(durationMs, level.coerceIn(0f, 1f)))
            options?.maxDurationMs?.let {
                if (durationMs >= it) return interrupt("The recording reached its longest duration.")
            }
        }
    }

    /** Ends the recording when the microphone fails or the system silences it. */
    private fun watch() {
        recorder.setOnErrorListener { _, what, extra -> interrupt("The recorder failed: $what/$extra.") }
        // Older versions do not tell an app that a call silenced it.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return
        silenced = recorder.watchSilence { interrupt("A call or another app took the microphone.") }
    }

    private val durationMs: Double
        @Synchronized get() = (before + (since?.let { SystemClock.elapsedRealtime() - it } ?: 0)).toDouble()

    @Synchronized
    fun pause() {
        val started = since ?: return
        recorder.pause()
        before += SystemClock.elapsedRealtime() - started
        since = null
    }

    @Synchronized
    fun resume() {
        if (since != null || isEnded) return
        recorder.resume()
        since = SystemClock.elapsedRealtime()
    }

    /** Ends the recording and keeps its file for [stop]. */
    private fun interrupt(message: String) {
        if (end()) interrupted(RecordingInterruption(result?.durationMs ?: 0.0, message))
    }

    /** Stops the microphone the first time. */
    @Synchronized
    private fun end(): Boolean {
        if (isEnded) return false
        isEnded = true
        ticker.cancel()
        val durationMs = durationMs
        since = null
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            silenced?.let(recorder::unregisterAudioRecordingCallback)
        }
        try {
            recorder.stop()
            result = Recording(Uri.fromFile(file).toString(), durationMs)
        } catch (error: RuntimeException) {
            // Stopping before any sound was encoded leaves no file.
            file.delete()
        } finally {
            recorder.release()
            microphones.release()
        }
        return true
    }

    /** The file, or `null` when it holds no sound. */
    suspend fun stop(): Recording? {
        end()
        ticker.join()
        return result
    }

    fun discard() {
        end()
        file.delete()
    }
}

/** Calls [silenced] when the system gives the microphone to a call or another app. */
@RequiresApi(Build.VERSION_CODES.Q)
internal fun AudioRecordingMonitor.watchSilence(silenced: () -> Unit): AudioManager.AudioRecordingCallback {
    val callback = object : AudioManager.AudioRecordingCallback() {
        override fun onRecordingConfigChanged(configs: List<AudioRecordingConfiguration>) {
            if (configs.any { it.isClientSilenced }) silenced()
        }
    }
    registerAudioRecordingCallback(Dispatchers.Default.asExecutor(), callback)
    return callback
}

/** The microphones of the device. */
internal class Microphones(context: Context) {
    private val manager = context.getSystemService(AudioManager::class.java)
    private var isCommunicating = false

    fun all(): List<Microphone> = devices().map { Microphone(it.id.toString(), it.name()) }

    /** One of each kind: a phone lists its own several times. */
    private fun devices(): List<AudioDeviceInfo> = manager.getDevices(AudioManager.GET_DEVICES_INPUTS)
        .filter { it.type in NAMES }
        .distinctBy { it.type to it.productName.toString() }

    private fun AudioDeviceInfo.name(): String {
        val name = NAMES.getValue(type)
        // The phone's own microphone has the name of the phone.
        return if (type == AudioDeviceInfo.TYPE_BUILTIN_MIC || productName.isBlank()) name else "$productName"
    }

    /** Uses the microphone if it is still there. Returns whether it is. */
    fun find(id: String): AudioDeviceInfo? = devices().firstOrNull { it.id.toString() == id }

    fun choose(id: String, recorder: MediaRecorder) {
        val device = find(id) ?: return
        connect(device)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) recorder.preferredDevice = device
    }

    /** A wireless headset gives its microphone only to an app that uses it as in a call. */
    fun connect(device: AudioDeviceInfo) {
        if (device.type !in WIRELESS || Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
        val headset = manager.availableCommunicationDevices.firstOrNull { it.type == device.type } ?: return
        isCommunicating = manager.setCommunicationDevice(headset)
    }

    fun release() {
        if (isCommunicating && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            manager.clearCommunicationDevice()
        }
        isCommunicating = false
    }

    private companion object {
        val WIRELESS = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            setOf(AudioDeviceInfo.TYPE_BLUETOOTH_SCO, AudioDeviceInfo.TYPE_BLE_HEADSET)
        } else {
            emptySet()
        }

        val NAMES = buildMap {
            put(AudioDeviceInfo.TYPE_BUILTIN_MIC, "Built-in microphone")
            put(AudioDeviceInfo.TYPE_WIRED_HEADSET, "Headset")
            put(AudioDeviceInfo.TYPE_USB_DEVICE, "USB microphone")
            put(AudioDeviceInfo.TYPE_USB_ACCESSORY, "USB microphone")
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                put(AudioDeviceInfo.TYPE_USB_HEADSET, "USB headset")
            }
            for (type in WIRELESS) put(type, "Wireless headset")
        }
    }
}
