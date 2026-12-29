package io.github.hyodotdev.crosstive.localdiscovery

import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.CancellableContinuation
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull

/** What an error number of [NsdManager] means. */
internal fun reason(code: Int): LocalDiscoveryError = when (code) {
    NsdManager.FAILURE_PERMISSION_DENIED -> LocalDiscoveryError.PermissionDenied()
    NsdManager.FAILURE_MAX_LIMIT -> LocalDiscoveryError.Failed("Android runs too many searches already.")
    else -> LocalDiscoveryError.Failed("Android's service discovery failed with $code.")
}

/** Runs [work], for which Android throws without the permission to the local network. */
internal inline fun <T> allowed(work: () -> T): T = try {
    work()
} catch (_: SecurityException) {
    throw LocalDiscoveryError.PermissionDenied()
}

/** Looks for the services of one type. */
internal class Search(
    private val manager: NsdManager,
    private val type: String,
    private val found: (Service) -> Unit,
    private val lost: (Service) -> Unit
) : NsdManager.DiscoveryListener {
    private val started = CompletableDeferred<Unit>()

    suspend fun start() {
        // A second call may wait too, so the failure goes to both.
        runCatching { allowed { manager.discoverServices(type, NsdManager.PROTOCOL_DNS_SD, this) } }
            .onFailure { started.completeExceptionally(it) }
        awaitStart()
    }

    /** Returns when the search runs, or throws why it does not. */
    suspend fun awaitStart() = started.await()

    fun stop() {
        // Android throws for a search that ended by itself.
        runCatching { manager.stopServiceDiscovery(this) }
        started.complete(Unit)
    }

    override fun onDiscoveryStarted(type: String) {
        started.complete(Unit)
    }

    override fun onStartDiscoveryFailed(type: String, code: Int) {
        started.completeExceptionally(reason(code))
    }

    override fun onServiceFound(info: NsdServiceInfo) = found(Service(info.serviceName, type))

    override fun onServiceLost(info: NsdServiceInfo) = lost(Service(info.serviceName, type))

    override fun onStopDiscoveryFailed(type: String, code: Int) = Unit

    override fun onDiscoveryStopped(type: String) = Unit
}

/** One service that Android announces for the app. */
internal class Registration(
    private val manager: NsdManager,
    /** The name, the type, and the port the app gave. */
    val asked: List<Any>
) : NsdManager.RegistrationListener {
    private var waiting: CancellableContinuation<String>? = null
    private val ended = CompletableDeferred<Unit>()

    /** Returns the name it got. */
    suspend fun start(info: NsdServiceInfo): String = suspendCancellableCoroutine {
        waiting = it
        try {
            allowed { manager.registerService(info, NsdManager.PROTOCOL_DNS_SD, this) }
        } catch (error: LocalDiscoveryError) {
            it.resumeWithException(error)
        }
    }

    fun stop() {
        // Android throws for one that is gone already.
        runCatching { manager.unregisterService(this) }.onFailure { ended.complete(Unit) }
    }

    /** Stops it, and returns once Android is done with it. */
    suspend fun end() {
        stop()
        withTimeoutOrNull(5_000) { ended.await() }
    }

    override fun onServiceRegistered(info: NsdServiceInfo) {
        // Android may tell again, with a name that changed later.
        waiting?.resume(info.serviceName)
        waiting = null
    }

    override fun onRegistrationFailed(info: NsdServiceInfo, code: Int) {
        waiting?.resumeWithException(reason(code))
        waiting = null
    }

    override fun onServiceUnregistered(info: NsdServiceInfo) {
        ended.complete(Unit)
    }

    override fun onUnregistrationFailed(info: NsdServiceInfo, code: Int) {
        ended.complete(Unit)
    }
}
