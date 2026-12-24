package io.github.hyodotdev.crosstive.haptics

import android.content.Context
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import io.github.hyodotdev.crosstive.Crosstive

/** The Kotlin implementation of the Haptics module. */
class HapticsModule : HapticsSpec {
    private val vibrator: Vibrator by lazy {
        val context = Crosstive.applicationContext
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            (context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as VibratorManager).defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            context.getSystemService(Context.VIBRATOR_SERVICE) as Vibrator
        }
    }

    override fun impact(style: ImpactStyle) = when (style) {
        ImpactStyle.LIGHT, ImpactStyle.SOFT -> play(longArrayOf(0, 50), intArrayOf(0, 30))
        ImpactStyle.MEDIUM, ImpactStyle.RIGID -> play(longArrayOf(0, 43), intArrayOf(0, 50))
        ImpactStyle.HEAVY -> play(longArrayOf(0, 60), intArrayOf(0, 70))
    }

    override fun selection() = play(longArrayOf(0, 50), intArrayOf(0, 30))

    override fun notification(outcome: Outcome) = when (outcome) {
        Outcome.SUCCESS -> play(longArrayOf(0, 40, 100, 40), intArrayOf(0, 50, 0, 60))
        Outcome.WARNING -> play(longArrayOf(0, 40, 120, 60), intArrayOf(0, 40, 0, 60))
        Outcome.ERROR -> play(longArrayOf(0, 60, 100, 40, 80, 50), intArrayOf(0, 50, 0, 40, 0, 50))
    }

    /** Pauses and pulses in turn, in milliseconds, each with its strength from 0 to 255. */
    private fun play(timings: LongArray, strengths: IntArray) =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            vibrator.vibrate(VibrationEffect.createWaveform(timings, strengths, -1))
        } else {
            // Android 7 knows one strength only.
            @Suppress("DEPRECATION")
            vibrator.vibrate(timings, -1)
        }
}
