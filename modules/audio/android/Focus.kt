package io.github.hyodotdev.crosstive.audio

import android.content.Context
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.audio.AudioFocusRequestCompat
import androidx.media3.common.audio.AudioManagerCompat
import androidx.media3.common.util.UnstableApi

/**
 * The app's place among the sounds of the device, one for all its sounds so that they do not stop
 * each other. Used on [PlayerThread] only.
 */
@OptIn(UnstableApi::class)
internal class Focus(context: Context, private val changed: (Change) -> Unit) {
    /** What another app, or a call, means for the sounds. */
    enum class Change { ENDED, INTERRUPTED, MAY_RESUME }

    private val manager = context.getSystemService(AudioManager::class.java)
    private var request: AudioFocusRequestCompat? = null
    private var isLost = false
    var mode = AudioMode(null, null, null)
        private set

    val attributes: AudioAttributes
        get() = AudioAttributes.Builder()
            .setUsage(if (usesEarpiece) C.USAGE_VOICE_COMMUNICATION else C.USAGE_MEDIA)
            .setContentType(if (usesEarpiece) C.AUDIO_CONTENT_TYPE_SPEECH else C.AUDIO_CONTENT_TYPE_MUSIC)
            .build()

    private val usesEarpiece get() = mode.usesEarpiece == true

    fun setMode(mode: AudioMode, isPlaying: Boolean) {
        val before = this.mode
        this.mode = mode
        if (before.mix != mode.mix) abandon()
        if (before.usesEarpiece != mode.usesEarpiece) route()
        if (isPlaying) take()
    }

    /** Asks the other apps to be quiet. Returns whether the app may play. */
    fun take(): Boolean {
        PlayerThread.handler.removeCallbacks(rest)
        if (request != null && !isLost) return true
        val gain = when (mode.mix ?: AudioMix.SOLO) {
            AudioMix.SOLO -> AudioManagerCompat.AUDIOFOCUS_GAIN
            AudioMix.DUCK -> AudioManagerCompat.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK
            AudioMix.MIX -> return true
        }
        // After a loss, the same request again. Android would tell an older one that this one took over.
        val asked = request ?: AudioFocusRequestCompat.Builder(gain)
            .setAudioAttributes(attributes)
            .setOnAudioFocusChangeListener(::onChange, PlayerThread.handler)
            .build()
        val isGranted =
            AudioManagerCompat.requestAudioFocus(manager, asked) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
        if (isGranted) {
            request = asked
            isLost = false
        }
        return isGranted
    }

    private fun onChange(change: Int) {
        when (change) {
            AudioManager.AUDIOFOCUS_GAIN -> {
                isLost = false
                changed(Change.MAY_RESUME)
            }

            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
                isLost = true
                changed(Change.INTERRUPTED)
            }

            AudioManager.AUDIOFOCUS_LOSS -> {
                abandon()
                changed(Change.ENDED)
            }
        }
    }

    private val rest = Runnable { abandon() }

    /** Gives other apps their sound back a moment after the last one, so that one may follow another. */
    fun release() {
        // A sound that waits for the end of a call needs to hear about it.
        if (request == null || isLost) return
        PlayerThread.handler.removeCallbacks(rest)
        PlayerThread.handler.postDelayed(rest, 700)
    }

    private fun abandon() {
        PlayerThread.handler.removeCallbacks(rest)
        request?.let { AudioManagerCompat.abandonAudioFocusRequest(manager, it) }
        request = null
        isLost = false
    }

    /** Sound of a call goes to the ear unless a speaker was chosen, which only this tells since Android 12. */
    private fun route() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
        val earpiece = manager.availableCommunicationDevices.firstOrNull {
            it.type == AudioDeviceInfo.TYPE_BUILTIN_EARPIECE
        }
        if (usesEarpiece && earpiece != null) {
            manager.setCommunicationDevice(earpiece)
        } else {
            manager.clearCommunicationDevice()
        }
    }
}
