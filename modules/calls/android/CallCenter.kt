package io.github.hyodotdev.crosstive.calls

import android.os.Build
import androidx.annotation.RequiresApi
import androidx.core.telecom.CallAttributesCompat
import androidx.core.telecom.CallException
import androidx.core.telecom.CallsManager
import io.github.hyodotdev.crosstive.Crosstive
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** The calls that are not over. */
@RequiresApi(Build.VERSION_CODES.O)
internal object CallCenter {
    /** By their `key`. */
    private val calls = ConcurrentHashMap<String, CallSession>()
    private var hasSound = false
    private val manager by lazy {
        CallsManager(Crosstive.applicationContext).apply {
            registerAppWithTelecom(
                CallsManager.CAPABILITY_BASELINE or CallsManager.CAPABILITY_SUPPORTS_VIDEO_CALLING
            )
        }
    }

    fun find(key: String): CallSession? = calls[key]

    fun all(): List<CallSession> = calls.values.sortedBy { it.began }

    fun forget(session: CallSession) {
        calls.remove(session.key, session)
        updateSound()
    }

    /** The app has the sound while any call is connected: one that waits does not take it from another. */
    @Synchronized
    fun updateSound() {
        val sounds = calls.values.any { it.active.state == CallState.CONNECTED }
        if (sounds == hasSound) return
        hasSound = sounds
        CallEvents.audioChanged.send(AudioChange(sounds))
    }

    suspend fun ring(call: Call) = add(CallSession(call, CallState.RINGING))

    suspend fun dial(call: Call) = add(CallSession(call, CallState.DIALING))

    /** Returns once Android has the call, which then runs on its own. */
    private suspend fun add(session: CallSession) {
        // The same push may come twice.
        if (calls.putIfAbsent(session.key, session) != null) return
        Crosstive.scope.launch {
            try {
                run(session)
                session.didEnd(isOwn = false)
            } catch (error: SecurityException) {
                session.refuse(CallsError.NotConfigured())
            } catch (error: CallException) {
                session.refuse(CallsError.Failed(error.message ?: error.toString()))
            } catch (error: UnsupportedOperationException) {
                session.refuse(CallsError.Unavailable())
            }
        }
        session.isAdded.await()
    }

    /** Android still counts a call for a moment after it ended, and refuses the next one until then. */
    private suspend fun run(session: CallSession, triesLeft: Int = 10) {
        try {
            manager.addCall(
                session.attributes,
                onAnswer = { session.answer(isOwn = false, isTold = true) },
                onDisconnect = { session.didEnd(isOwn = false) },
                onSetActive = { session.held(false) },
                onSetInactive = { session.held(true) }
            ) { session.run(this) }
            return
        } catch (error: CallException) {
            val isRefused = error.code == CallException.ERROR_UNKNOWN ||
                error.code == CallException.ERROR_CALL_NOT_PERMITTED_AT_PRESENT_TIME
            if (!isRefused || session.isAdded.isCompleted || triesLeft == 0) throw error
        }
        delay(200)
        run(session, triesLeft - 1)
    }

    /** The address Android shows for [handle] where it shows one. */
    fun attributes(call: Call, isIncoming: Boolean) = CallAttributesCompat(
        displayName = call.name,
        address = android.net.Uri.fromParts(if ("@" in call.handle) "sip" else "tel", call.handle, null),
        direction = if (isIncoming) {
            CallAttributesCompat.DIRECTION_INCOMING
        } else {
            CallAttributesCompat.DIRECTION_OUTGOING
        },
        callType = if (call.video == true) {
            CallAttributesCompat.CALL_TYPE_VIDEO_CALL
        } else {
            CallAttributesCompat.CALL_TYPE_AUDIO_CALL
        },
        callCapabilities = CallAttributesCompat.SUPPORTS_SET_INACTIVE
    )
}
