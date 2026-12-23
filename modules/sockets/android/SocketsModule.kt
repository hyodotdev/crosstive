package io.github.hyodotdev.crosstive.sockets

import java.io.Closeable
import java.net.DatagramPacket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the Sockets module. */
class SocketsModule : SocketsSpec {
    /** What is open, by its ID. */
    private val open = ConcurrentHashMap<String, Closeable>()

    /** A thread for each call that waits, since Java's sockets block. Idle ones end by themselves. */
    private val waiting = Executors.newCachedThreadPool { Thread(it, "crosstive.sockets") }
        .asCoroutineDispatcher()

    override suspend fun connect(host: String, port: UShort, options: ConnectOptions?): Connection = run {
        val timeout = (options?.timeoutMs ?: 30_000.0).coerceIn(1.0, Int.MAX_VALUE.toDouble()).toInt()
        val socket = reach(host, port.toInt(), timeout)
        if (options?.secure == true) added(secured(socket, host, timeout)) else added(socket)
    }

    override suspend fun read(id: String): ByteArray? {
        val socket = open[id] as? Socket ?: return null
        return run(unless = { !open.containsKey(id) }) {
            val buffer = ByteArray(BUFFER)
            val count = socket.getInputStream().read(buffer)
            if (count < 0) null else buffer.copyOf(count)
        }
    }

    override suspend fun write(id: String, data: ByteArray) {
        val socket = connection(id)
        run {
            // Two calls must not mix their bytes.
            synchronized(socket) { socket.getOutputStream().write(data) }
        }
    }

    override suspend fun finish(id: String) {
        val socket = connection(id)
        run { synchronized(socket) { socket.shutdownOutput() } }
    }

    override suspend fun listen(port: UShort?): Endpoint = run {
        val server = ServerSocket()
        // A port that was just closed is free again at once.
        server.reuseAddress = true
        server.binding { bind(InetSocketAddress(port?.toInt() ?: 0)) }
        Endpoint(add(server), server.localPort.toUShort())
    }

    override suspend fun accept(id: String): Connection? {
        val server = open[id] as? ServerSocket ?: return null
        return run(unless = { !open.containsKey(id) }) { added(server.accept()) }
    }

    override suspend fun openUdp(options: UdpOptions?): Endpoint = run {
        val udp = Udp(options)
        Endpoint(add(udp), udp.port.toUShort())
    }

    override suspend fun send(id: String, data: ByteArray, host: String, port: UShort) {
        val udp = open[id] as? Udp ?: throw SocketsError.Closed()
        run { udp.send(DatagramPacket(data, data.size, InetAddress.getByName(host), port.toInt())) }
    }

    override suspend fun receive(id: String): Datagram? {
        val udp = open[id] as? Udp ?: return null
        return run(unless = { !open.containsKey(id) }) {
            val packet = udp.receive()
            Datagram(
                packet.data.copyOf(packet.length),
                packet.address.hostAddress.orEmpty(),
                packet.port.toUShort()
            )
        }
    }

    override suspend fun close(id: String) {
        val closing = open.remove(id) ?: return
        // Telling the other side can wait for the network.
        withContext(waiting) { runCatching { closing.close() } }
    }

    /** The next JavaScript does not know the IDs. */
    override fun javaScriptStopped() {
        val closing = open.keys.mapNotNull(open::remove)
        waiting.executor.execute { closing.forEach { runCatching { it.close() } } }
    }

    private fun connection(id: String) = open[id] as? Socket ?: throw SocketsError.Closed()

    private fun add(new: Closeable) = UUID.randomUUID().toString().also { open[it] = new }

    private fun added(socket: Socket): Connection {
        // Small messages go out at once.
        socket.tcpNoDelay = true
        return Connection(add(socket), socket.inetAddress.hostAddress.orEmpty(), socket.port.toUShort())
    }

    /** Tries the addresses of [host] one after the other. */
    private fun reach(host: String, port: Int, timeout: Int): Socket {
        val addresses = InetAddress.getAllByName(host)
        for ((index, address) in addresses.withIndex()) {
            val socket = Socket()
            try {
                socket.connect(InetSocketAddress(address, port), timeout)
                return socket
            } catch (error: java.io.IOException) {
                socket.close()
                if (index == addresses.lastIndex) throw error
            }
        }
        error("A host has at least one address.")
    }

    private fun secured(socket: Socket, host: String, timeout: Int): Socket {
        try {
            val factory = SSLSocketFactory.getDefault() as SSLSocketFactory
            val secure = factory.createSocket(socket, host, socket.port, true) as SSLSocket
            // Without it, any valid certificate would do, whoever it belongs to.
            secure.sslParameters = secure.sslParameters.apply { endpointIdentificationAlgorithm = "HTTPS" }
            secure.soTimeout = timeout
            secure.startHandshake()
            secure.soTimeout = 0
            return secure
        } catch (error: java.io.IOException) {
            socket.close()
            throw error
        }
    }

    /** Runs [work] on its own thread. A failure is `null` when [unless] says that `close` caused it. */
    private suspend fun <T> run(unless: () -> Boolean, work: () -> T): T? = try {
        run(work)
    } catch (error: SocketsError) {
        if (unless()) null else throw error
    }

    private suspend fun <T> run(work: () -> T): T = withContext(waiting) {
        try {
            work()
        } catch (error: java.io.IOException) {
            throw reason(error)
        } catch (error: SecurityException) {
            throw SocketsError.NotAllowed(error.message ?: error.toString())
        }
    }

    private companion object {
        const val BUFFER = 64 * 1024
    }
}
