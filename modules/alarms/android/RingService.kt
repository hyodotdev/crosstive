package io.github.hyodotdev.crosstive.alarms

import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.Vibrator
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import io.github.hyodotdev.crosstive.Crosstive
import java.io.File
import java.io.IOException

/** Plays the sound of the alarm that rings, until somebody stops it. */
class RingService : Service() {
    private val handler = Handler(Looper.getMainLooper())
    private var player: MediaPlayer? = null
    private var id: String? = null
    private var newestStart = 0

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        newestStart = startId
        val alarm = intent?.getStringExtra(ID)?.let(AlarmBook::find)
        val isRinging = alarm?.state == AlarmState.RINGING
        // Android wants a notification of every service it was asked to start, also when it is too late.
        val shown = alarm ?: StoredAlarm(id = "", title = "", state = AlarmState.RINGING, nextMs = 0)
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            ServiceInfo.FOREGROUND_SERVICE_TYPE_SYSTEM_EXEMPTED
        } else {
            0
        }
        ServiceCompat.startForeground(this, NOTICE, AlarmNotices.ringing(shown), type)
        if (alarm == null || !isRinging) {
            stopSelf(startId)
            return START_NOT_STICKY
        }
        quiet()
        id = alarm.id
        play(alarm)
        vibrate()
        // Nobody is there. The phone's own clock gives up after a while too.
        handler.postDelayed({ AlarmBook.stop(alarm.id) }, LIMIT)
        return START_NOT_STICKY
    }

    override fun onDestroy() {
        quiet()
        current = null
    }

    override fun onCreate() {
        current = this
    }

    private fun play(alarm: StoredAlarm) {
        val own = File(AlarmSound.folder(this), alarm.sound).takeIf { alarm.sound.isNotEmpty() }
        // A sound that is gone, or that the app may not read, must not make an alarm silent.
        val sounds = listOfNotNull(
            own?.let(Uri::fromFile),
            RingtoneManager.getActualDefaultRingtoneUri(this, RingtoneManager.TYPE_ALARM),
            RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM),
            RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
        )
        for (sound in sounds) {
            val next = MediaPlayer()
            try {
                next.setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ALARM)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build()
                )
                next.setWakeMode(this, PowerManager.PARTIAL_WAKE_LOCK)
                next.setDataSource(this, sound)
                next.isLooping = true
                next.prepare()
                next.start()
                player = next
                return
            } catch (_: IOException) {
                next.release()
            } catch (_: SecurityException) {
                next.release()
            }
        }
    }

    private fun vibrate() {
        val pattern = longArrayOf(0, 500, 500)
        val vibrator = ContextCompat.getSystemService(this, Vibrator::class.java) ?: return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            vibrator.vibrate(VibrationEffect.createWaveform(pattern, 0))
        } else {
            @Suppress("DEPRECATION")
            vibrator.vibrate(pattern, 0)
        }
    }

    private fun quiet() {
        handler.removeCallbacksAndMessages(null)
        player?.release()
        player = null
        ContextCompat.getSystemService(this, Vibrator::class.java)?.cancel()
    }

    internal companion object {
        private const val ID = "id"
        private const val NOTICE = 0x616c726d
        private const val LIMIT = 10 * 60 * 1000L

        @Volatile
        private var current: RingService? = null

        /** The alarm that rings, which is none in an app that was ended meanwhile. */
        @Volatile
        private var ringing: String? = null

        fun isRinging(id: String) = ringing == id

        fun ring(id: String) {
            ringing = id
            val context: Context = Crosstive.applicationContext
            ContextCompat.startForegroundService(
                context,
                Intent(context, RingService::class.java).putExtra(ID, id)
            )
        }

        /** Ends the sound and the screen of an alarm. */
        fun silence(id: String) {
            if (ringing == id) ringing = null
            RingActivity.close(id)
            val service = current ?: return
            // Not the start of a newer alarm, whose notification Android waits for.
            service.handler.post { if (service.id == id) service.stopSelf(service.newestStart) }
        }
    }
}
