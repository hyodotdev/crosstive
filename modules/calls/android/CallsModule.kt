package io.github.hyodotdev.crosstive.calls

import android.content.pm.PackageManager
import android.os.Build
import android.telecom.DisconnectCause
import androidx.annotation.RequiresApi
import io.github.hyodotdev.crosstive.Crosstive
import java.util.UUID
import kotlinx.coroutines.flow.Flow

/** The Kotlin implementation of the Calls module. Android has calls of apps from 8 on. */
class CallsModule : CallsSpec {
    init {
        // A call may start the app, and its notification brings the answer.
        CallScreen.begin()
    }

    override suspend fun showIncoming(call: Call) {
        requireCalls()
        requireInput(call)
        CallCenter.ring(call)
    }

    override suspend fun startOutgoing(call: Call) {
        requireCalls()
        requireInput(call)
        CallCenter.dial(call)
    }

    override suspend fun setConnected(id: String) = find(id).connect()

    override suspend fun answer(id: String) = find(id).answer(isOwn = true)

    override suspend fun end(id: String, reason: EndReason?) {
        requireCalls()
        val cause = when (reason ?: EndReason.HUNG_UP) {
            EndReason.HUNG_UP -> DisconnectCause.LOCAL
            EndReason.UNANSWERED -> DisconnectCause.MISSED
            EndReason.REMOTE_HUNG_UP, EndReason.ELSEWHERE_HANDLED, EndReason.FAILED -> DisconnectCause.REMOTE
        }
        CallCenter.find(key(id))?.end(cause, isOwn = true)
    }

    override suspend fun setMuted(id: String, muted: Boolean) = find(id).mute(muted)

    override suspend fun setOnHold(id: String, onHold: Boolean) = find(id).hold(onHold)

    override suspend fun active(): List<ActiveCall> =
        if (hasCalls) CallCenter.all().map { it.active } else emptyList()

    override fun answered(): Flow<CallId> = CallEvents.answered.flow

    override fun ended(): Flow<CallId> = CallEvents.ended.flow

    override fun muteChanged(): Flow<MuteChange> = CallEvents.muteChanged.flow

    override fun holdChanged(): Flow<HoldChange> = CallEvents.holdChanged.flow

    override fun audioChanged(): Flow<AudioChange> = CallEvents.audioChanged.flow

    @RequiresApi(Build.VERSION_CODES.O)
    private fun find(id: String): CallSession {
        requireCalls()
        return CallCenter.find(key(id)) ?: throw CallsError.NotFound()
    }

    private fun requireInput(call: Call) {
        key(call.id)
        if (call.name.isEmpty()) throw CallsError.InvalidInput("`name` is empty.")
        if (call.handle.isEmpty()) throw CallsError.InvalidInput("`handle` is empty.")
    }

    /** What a call is kept by, the same for an `id` in upper and in lower case. */
    private fun key(id: String): String = try {
        UUID.fromString(id).toString()
    } catch (_: IllegalArgumentException) {
        throw CallsError.InvalidInput("`id` is no UUID.")
    }

    private fun requireCalls() {
        if (!hasCalls) throw CallsError.Unavailable()
    }

    private val hasCalls: Boolean
        get() = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            Crosstive.applicationContext.packageManager.hasSystemFeature(PackageManager.FEATURE_MICROPHONE)
}
