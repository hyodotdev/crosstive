package io.github.hyodotdev.crosstive.sockets

import io.github.hyodotdev.crosstive.Crosstive
import java.io.Closeable
import java.io.IOException
import java.net.DatagramPacket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger
import javax.net.ssl.SSLException
import javax.net.ssl.SSLSocket
import javax.net.ssl.SSLSocketFactory
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.async
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

/** The Kotlin implementation of the Sockets module. */
class SocketsModule : SocketsSpec {
    /** What is open, by its ID. */
    private val open = ConcurrentHashMap<String, Closeable>()

    /** Counts the JavaScripts. What one of them asked for is not left open for the next. */
    private val pages = AtomicInteger()

    /** A thread for each call that waits, since Java's sockets block. Idle ones end by themselves. */
    private val waiting = Executors.newCachedThreadPool { Thread(it, "crosstive.sockets") }
        .asCoroutineDispatcher()

    override suspend fun connect(host: String, port: UShort, options: ConnectOptions?): Connection {
        val page = pages.get()
        val timeout = (options?.timeoutMs ?: 30_000.0).coerceIn(1.0, Int.MAX_VALUE.toDouble()).toLong()
        val reaching = Crosstive.scope.async {
            blocking { reach(host, port.toInt(), options?.secure == true, Deadline(timeout)) }
        }
        val socket = withTimeoutOrNull(timeout) { reaching.await() }
        if (socket == null) {
            // Nothing ends the search for a name, so what comes too late is closed.
            Crosstive.scope.launch(waiting) { runCatching { reaching.await().close() } }
            throw SocketsError.TimedOut()
        }
        return added(socket, page)
    }

    override suspend fun read(id: String): ByteArray? {
        val stream = open[id] as? Stream ?: return null
        return blocking(unless = { !open.containsKey(id) }) {
            val buffer = ByteArray(BUFFER)
            val count = stream.socket.getInputStream().read(buffer)
            if (count < 0) null else buffer.copyOf(count)
        }
    }

    override suspend fun write(id: String, data: ByteArray) = inTurn(id) { it.getOutputStream().write(data) }

    override suspend fun finish(id: String) = inTurn(id) { it.shutdownOutput() }

    /** Sends in the order of the calls, so it waits for its turn before it takes a thread. */
    private suspend fun inTurn(id: String, work: (Socket) -> Unit) {
        val stream = open[id] as? Stream ?: throw SocketsError.Closed()
        stream.turn.withLock { blocking { work(stream.socket) } }
    }

    override suspend fun listen(port: UShort?): Endpoint {
        val page = pages.get()
        return blocking {
            val server = ServerSocket()
            // A port that was just closed is free again at once.
            server.reuseAddress = true
            server.binding { bind(InetSocketAddress(port?.toInt() ?: 0)) }
            Endpoint(add(server, page), server.localPort.toUShort())
        }
    }

    override suspend fun accept(id: String): Connection? {
        val page = pages.get()
        val server = open[id] as? ServerSocket ?: return null
        return blocking(unless = { !open.containsKey(id) }) {
            added(server.accept().apply { tcpNoDelay = true }, page)
        }
    }

    override suspend fun openUdp(options: UdpOptions?): Endpoint {
        val page = pages.get()
        return blocking {
            val udp = Udp(options)
            Endpoint(add(udp, page), udp.port.toUShort())
        }
    }

    override suspend fun send(id: String, data: ByteArray, host: String, port: UShort) {
        val udp = open[id] as? Udp ?: throw SocketsError.Closed()
        blocking { udp.send(DatagramPacket(data, data.size, InetAddress.getByName(host), port.toInt())) }
    }

    override suspend fun receive(id: String): Datagram? {
        val udp = open[id] as? Udp ?: return null
        return blocking(unless = { !open.containsKey(id) }) {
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
        pages.incrementAndGet()
        for (closing in open.keys.mapNotNull(open::remove)) {
            waiting.executor.execute { runCatching { closing.close() } }
        }
    }

    /** Keeps [new] open for the JavaScript that asked for it, and closes it when that one is gone. */
    private fun add(new: Closeable, page: Int): String {
        val id = UUID.randomUUID().toString()
        open[id] = new
        if (page != pages.get()) {
            open.remove(id)
            new.close()
            throw SocketsError.Closed()
        }
        return id
    }

    private fun added(socket: Socket, page: Int) = Connection(
        add(Stream(socket), page),
        socket.inetAddress.hostAddress.orEmpty(),
        socket.port.toUShort()
    )

    /** Tries the addresses of [host] one after the other, each for its share of the time. */
    private fun reach(host: String, port: Int, secure: Boolean, deadline: Deadline): Socket {
        val addresses = InetAddress.getAllByName(host)
        for ((index, address) in addresses.withIndex()) {
            val socket = Socket()
            try {
                // Small messages go out at once.
                socket.tcpNoDelay = true
                val share = maxOf(deadline.left / (addresses.size - index), 1)
                socket.connect(InetSocketAddress(address, port), share)
            } catch (error: IOException) {
                socket.close()
                if (index == addresses.lastIndex) throw error
                continue
            }
            return if (secure) secured(socket, host, deadline) else socket
        }
        error("A host has at least one address.")
    }

    private fun secured(socket: Socket, host: String, deadline: Deadline): Socket {
        try {
            val factory = SSLSocketFactory.getDefault() as SSLSocketFactory
            val secure = factory.createSocket(socket, host, socket.port, true) as SSLSocket
            // Without it, any valid certificate would do, whoever it belongs to.
            secure.sslParameters = secure.sslParameters.apply { endpointIdentificationAlgorithm = "HTTPS" }
            secure.soTimeout = deadline.left
            secure.startHandshake()
            secure.soTimeout = 0
            return secure
        } catch (error: IOException) {
            socket.close()
            // Once the connection is open, the same errors mean that it broke. A server without TLS
            // may also just hang up.
            throw if (!error.isLate && (error is SSLException || reason(error) is SocketsError.Closed)) {
                SocketsError.Untrusted(error.message ?: error.toString())
            } else {
                error
            }
        }
    }

    /** Runs [work] on its own thread. A failure is `null` when [unless] says that `close` caused it. */
    private suspend fun <T> blocking(unless: () -> Boolean, work: () -> T): T? = try {
        blocking(work)
    } catch (error: SocketsError) {
        if (unless()) null else throw error
    }

    private suspend fun <T> blocking(work: () -> T): T = withContext(waiting) {
        try {
            work()
        } catch (error: IOException) {
            throw reason(error)
        } catch (error: SecurityException) {
            throw SocketsError.PermissionDenied(error.message ?: error.toString())
        }
    }

    /** A TCP connection, and the line of the calls that send over it. */
    private class Stream(val socket: Socket) : Closeable {
        /** The first to come is the first to go. `close` does not wait for it. */
        val turn = Mutex()

        override fun close() = socket.close()
    }

    /** The end of the time that a whole call has. */
    private class Deadline(milliseconds: Long) {
        private val end = System.nanoTime() + milliseconds * 1_000_000

        /** In milliseconds, and never 0, which means no limit to Java. */
        val left get() = ((end - System.nanoTime()) / 1_000_000).coerceAtLeast(1).toInt()
    }

    private companion object {
        const val BUFFER = 64 * 1024
    }
}
