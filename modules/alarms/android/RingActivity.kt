package io.github.hyodotdev.crosstive.alarms

import android.app.Activity
import android.content.Intent
import android.content.res.ColorStateList
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.view.Gravity
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextClock
import android.widget.TextView
import java.lang.ref.WeakReference

/** What the user sees over the lock screen while an alarm rings: the time, its title, and its buttons. */
class RingActivity : Activity() {
    private var id: String? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                    WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
            )
        }
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        shown = WeakReference(this)
        show(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        // A screen that is made again shows the alarm that rings now.
        setIntent(intent)
        show(intent)
    }

    private fun show(intent: Intent) {
        val alarm = intent.getStringExtra(ID)?.let(AlarmBook::find)
        // Somebody stopped it while this was opening.
        if (alarm == null || alarm.state != AlarmState.RINGING) return finish()
        id = alarm.id
        val screen = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(Color.BLACK)
            setPadding(px(32), px(48), px(32), px(48))
        }
        screen.addView(
            TextClock(this).apply {
                textSize = 72f
                setTextColor(Color.WHITE)
                gravity = Gravity.CENTER
            },
            LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT)
        )
        screen.addView(
            TextView(this).apply {
                text = alarm.title
                textSize = 24f
                setTextColor(Color.WHITE)
                gravity = Gravity.CENTER
            },
            LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT).apply { bottomMargin = px(64) }
        )
        if (alarm.snoozeMinutes > 0) {
            screen.addView(button(alarm.snoozeText, alarm.tint) { AlarmBook.snooze(alarm.id) }, wide())
        }
        screen.addView(button(alarm.stopText, Color.DKGRAY) { AlarmBook.stop(alarm.id) }, wide())
        setContentView(screen)
    }

    private fun button(label: String, color: Int, act: () -> Unit) = Button(this).apply {
        text = label
        textSize = 20f
        isAllCaps = false
        setTextColor(Color.WHITE)
        backgroundTintList = ColorStateList.valueOf(color)
        setOnClickListener {
            act()
            finish()
        }
    }

    private fun wide() = LinearLayout.LayoutParams(MATCH_PARENT, px(64)).apply { topMargin = px(12) }

    private fun px(dp: Int) = (dp * resources.displayMetrics.density).toInt()

    internal companion object {
        const val ID = "id"
        private var shown = WeakReference<RingActivity>(null)

        fun close(id: String) {
            val screen = shown.get() ?: return
            screen.runOnUiThread { if (screen.id == id) screen.finish() }
        }
    }
}
