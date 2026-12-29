package io.github.hyodotdev.crosstive.audio

import android.annotation.SuppressLint
import android.content.Context
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Build
import io.github.hyodotdev.crosstive.Broadcast
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.concurrent.thread
import kotlin.math.sqrt

/** Reads the microphone without a file. */
internal class Listener(
    context: Context,
    options: ListeningOptions?,
    private val heard: Broadcast<HeardSound>,
    private val interrupted: (String) -> Unit
) {
    private val rate = options?.sampleRate?.toInt() ?: 16_000
    private val microphones = Microphones(context)
    private val record: AudioRecord

    @Volatile
    private var isEnded = false
    private val reader: Thread
    private var silenced: AudioManager.AudioRecordingCallback? = null

    init {
        if (rate !in 8_000..48_000) throw AudioError.InvalidInput("`sampleRate` must be from 8000 to 48000.")
        record = open()
        options?.microphone?.let(microphones::find)?.let {
            microphones.connect(it)
            record.preferredDevice = it
        }
        record.startRecording()
        if (record.recordingState != AudioRecord.RECORDSTATE_RECORDING) {
            close()
            throw AudioError.Failed("The microphone did not start.")
        }
        reader = thread(name = "crosstive-audio-listener") { read() }
        // Older versions do not tell an app that a call silenced it.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            silenced = record.watchSilence { interrupted("A call or another app took the microphone.") }
        }
    }

    // `AudioModule` checks the permission.
    @SuppressLint("MissingPermission")
    private fun open(): AudioRecord {
        val channel = AudioFormat.CHANNEL_IN_MONO
        val encoding = AudioFormat.ENCODING_PCM_16BIT
        // Room for half a second, in whole samples, so that a busy moment loses nothing.
        val size = maxOf(AudioRecord.getMinBufferSize(rate, channel, encoding), rate / 2 * 2)
        val record = AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, rate, channel, encoding, size)
        if (record.state != AudioRecord.STATE_INITIALIZED) {
            record.release()
            throw AudioError.Failed("The microphone did not open.")
        }
        return record
    }

    private fun read() {
        // A tenth of a second.
        val samples = ShortArray(rate / 10)
        while (!isEnded) {
            val count = record.read(samples, 0, samples.size)
            if (isEnded) return
            if (count < 0) return interrupted("The microphone stopped: $count.")
            if (count == 0) continue
            val bytes = ByteBuffer.allocate(count * 2).order(ByteOrder.LITTLE_ENDIAN)
            bytes.asShortBuffer().put(samples, 0, count)
            var power = 0.0
            for (index in 0 until count) power += samples[index].toDouble() * samples[index]
            // A full-scale tone is 1.
            val level = sqrt(power / count) / 32_768 * sqrt(2.0)
            heard.send(HeardSound(bytes.array(), rate.toUInt(), level.toFloat().coerceAtMost(1f)))
        }
    }

    fun stop() {
        isEnded = true
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            silenced?.let(record::unregisterAudioRecordingCallback)
        }
        record.stop()
        if (Thread.currentThread() !== reader) reader.join()
        close()
    }

    private fun close() {
        record.release()
        microphones.release()
    }
}
