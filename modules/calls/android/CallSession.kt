package io.github.hyodotdev.crosstive.calls

import android.content.Context
import android.media.AudioManager
import android.os.Build
import android.telecom.DisconnectCause
import androidx.annotation.RequiresApi
import androidx.core.telecom.CallControlResult
import androidx.core.telecom.CallControlScope
import io.github.hyodotdev.crosstive.Crosstive
import java.util.UUID
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.launch

/** One call, from its first ring to its end. */
@RequiresApi(Build.VERSION_CODES.O)
internal class CallSession(val call: Call, @Volatile private var state: CallState) {
    /** As the app wrote it, which its events give back. */
    val id: String = call.id

    /** The same for an `id` in upper and in lower case. */
    val key: String = UUID.fromString(id).toString()
    val began = System.currentTimeMillis()

    /** When somebody answered it, which `CallScreen` asks for first at that moment. */
    val answeredAt by lazy(System::currentTimeMillis)
    val isAdded = CompletableDeferred<Unit>()
    val attributes = CallCenter.attributes(call, isIncoming = state == CallState.RINGING)

    @Volatile private var scope: CallControlScope? = null

    @Volatile private var muted = false

    @Volatile private var cause = DisconnectCause.LOCAL
    private var isOver = false
    private var hasSound = false

    val active get() = ActiveCall(id, state, muted)

    /** Android has the call, and [scope] changes it from now on. */
    fun run(scope: CallControlScope) {
        this.scope = scope
        val isLate = synchronized(this) {
            if (!isOver) CallScreen.show(this, state)
            isOver
        }
        isAdded.complete(Unit)
        if (isLate) {
            // It ended while Android was adding it, so Android has to hear of the end now.
            scope.launch { scope.disconnect(DisconnectCause(cause)) }
            return
        }
        if (state == CallState.RINGING) {
            scope.launch {
                delay(RINGS_FOR_MILLIS)
                if (state == CallState.RINGING) end(DisconnectCause.MISSED, isOwn = false)
            }
        }
        scope.launch {
            scope.isMuted.distinctUntilChanged().collect {
                if (it != muted) {
                    muted = it
                    CallEvents.muteChanged.send(MuteChange(id, it))
                }
            }
        }
    }

    fun refuse(error: CallsError) {
        CallCenter.forget(this)
        CallScreen.hide(this)
        isAdded.completeExceptionally(error)
    }

    /** [isOwn] is whether the app did it, and [isTold] whether Android knows already. */
    suspend fun answer(isOwn: Boolean, isTold: Boolean = false) {
        if (state != CallState.RINGING) return
        if (!isTold) check(scope?.answer(attributes.callType))
        become(CallState.CONNECTED)
        if (!isOwn) CallEvents.answered.send(CallId(id))
    }

    suspend fun connect() {
        check(scope?.setActive())
        become(CallState.CONNECTED)
    }

    suspend fun hold(onHold: Boolean) {
        check(if (onHold) scope?.setInactive() else scope?.setActive())
        become(if (onHold) CallState.ON_HOLD else CallState.CONNECTED)
    }

    /** Android did it, such as for a call of the phone. */
    fun held(onHold: Boolean) {
        become(if (onHold) CallState.ON_HOLD else CallState.CONNECTED)
        CallEvents.holdChanged.send(HoldChange(id, onHold))
    }

    /** Android has one microphone switch for all calls. */
    fun mute(muted: Boolean) {
        this.muted = muted
        val audio = Crosstive.applicationContext.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        audio.isMicrophoneMute = muted
    }

    suspend fun end(cause: Int, isOwn: Boolean) {
        // Android refuses `LOCAL` for a call that nobody answered.
        val isRefused = state == CallState.RINGING && cause == DisconnectCause.LOCAL
        this.cause = if (isRefused) DisconnectCause.REJECTED else cause
        didEnd(isOwn)
        scope?.disconnect(DisconnectCause(this.cause))
    }

    @Synchronized
    fun didEnd(isOwn: Boolean) {
        if (isOver) return
        isOver = true
        CallCenter.forget(this)
        CallScreen.hide(this)
        if (muted) mute(false)
        if (hasSound) CallEvents.audioChanged.send(AudioChange(false))
        if (!isOwn) CallEvents.ended.send(CallId(id))
    }

    @Synchronized
    private fun become(next: CallState) {
        if (isOver || state == next) return
        state = next
        CallScreen.show(this, next)
        val sounds = next == CallState.CONNECTED
        if (sounds != hasSound) {
            hasSound = sounds
            CallEvents.audioChanged.send(AudioChange(sounds))
        }
    }

    private fun check(result: CallControlResult?) {
        when (result) {
            is CallControlResult.Success -> Unit
            is CallControlResult.Error -> throw CallsError.Failed("Android refused with ${result.errorCode}.")
            null -> throw CallsError.NoSuchCall()
        }
    }

    private companion object {
        /** The app's JavaScript cannot count this in the background, where its timers rest. */
        const val RINGS_FOR_MILLIS = 60_000L
    }
}
