package io.github.hyodotdev.crosstive.wifi

import android.net.ConnectivityManager
import android.net.wifi.WifiManager
import android.os.Build
import io.github.hyodotdev.crosstive.Broadcast
import io.github.hyodotdev.crosstive.Crosstive
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.sync.Mutex

/** The Kotlin implementation of the Wifi module. */
class WifiModule : WifiSpec {
    private val lost = Broadcast<LostNetwork>()
    private val connectivity = Crosstive.applicationContext.getSystemService(ConnectivityManager::class.java)
    private val wifi = Crosstive.applicationContext.getSystemService(WifiManager::class.java)

    /** Held while the system asks the user. */
    private val asking = Mutex()

    /** The network of `join`, also while the user is asked for it. */
    @Volatile
    private var joined: JoinedNetwork? = null

    override fun canSave(): Boolean = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R

    override suspend fun save(network: WifiCredentials): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) throw WifiError.Unsupported()
        network.check()
        if (network.isPrefix == true) throw WifiError.InvalidInput("`save` needs the whole name.")
        return whileAsking { saveNetwork(network) }
    }

    override suspend fun join(network: WifiCredentials) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) throw WifiError.Unsupported()
        network.check()
        // Android shows its question only above the app.
        if (Crosstive.currentActivity == null) throw WifiError.Busy()
        whileAsking {
            joined?.leave()
            val new = JoinedNetwork(connectivity, network) {
                joined = null
                lost.send(LostNetwork(network.name))
            }
            // Already now, so that a JavaScript reload also ends the question to the user.
            joined = new
            try {
                new.join()
            } catch (error: WifiError) {
                joined = null
                throw error
            }
        }
    }

    override suspend fun leave(name: String) {
        val network = joined?.takeIf { it.name == name } ?: return
        joined = null
        network.leave()
    }

    override suspend fun current(): WifiNetwork? = currentNetwork(connectivity, wifi)

    override fun lostAndroid(): Flow<LostNetwork> = lost.flow

    override fun javaScriptStopped() {
        joined?.leave()
        joined = null
    }

    private suspend fun <T> whileAsking(work: suspend () -> T): T {
        if (!asking.tryLock()) throw WifiError.Busy()
        try {
            return work()
        } finally {
            asking.unlock()
        }
    }

    /** Android refuses these with an exception that names no field. */
    private fun WifiCredentials.check() {
        if (name.toByteArray().size !in 1..32) {
            throw WifiError.InvalidInput("`name` must have 1 to 32 bytes.")
        }
        val password = password ?: return
        if (password.length !in 8..63 || password.any { it.code !in 32..126 }) {
            throw WifiError.InvalidInput("`password` must have 8 to 63 characters, without accents.")
        }
    }
}
