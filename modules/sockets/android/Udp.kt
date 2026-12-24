package io.github.hyodotdev.crosstive.sockets

import android.content.Context
import android.net.wifi.WifiManager
import io.github.hyodotdev.crosstive.Crosstive
import java.io.Closeable
import java.net.DatagramPacket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.MulticastSocket

/** A UDP socket, and what its options need. */
internal class Udp(options: UdpOptions?) : Closeable {
    private val socket = MulticastSocket(null)

    /** Wi-Fi drops messages to a group unless an app says that it wants them. */
    private var lock: WifiManager.MulticastLock? = null

    init {
        try {
            // Other apps may listen for the same announcements.
            socket.reuseAddress = options?.group != null
            socket.broadcast = options?.broadcast == true
            socket.binding { bind(InetSocketAddress(options?.port?.toInt() ?: 0)) }
            options?.group?.let { group ->
                lock = Crosstive.applicationContext.getSystemService(Context.WIFI_SERVICE)
                    .let { it as WifiManager }
                    .createMulticastLock("crosstive.sockets")
                    .apply { acquire() }
                socket.joinGroup(InetSocketAddress(InetAddress.getByName(group), 0), null)
            }
        } catch (error: java.io.IOException) {
            close()
            throw error
        } catch (error: SocketsError) {
            close()
            throw error
        }
    }

    val port: Int get() = socket.localPort

    fun send(packet: DatagramPacket) = socket.send(packet)

    fun receive() = DatagramPacket(ByteArray(LARGEST), LARGEST).also(socket::receive)

    override fun close() {
        socket.close()
        lock?.release()
        lock = null
    }

    private companion object {
        /** What one message can hold. */
        const val LARGEST = 65_535
    }
}
