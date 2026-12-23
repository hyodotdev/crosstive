package io.github.hyodotdev.crosstive.sockets

import android.system.ErrnoException
import android.system.OsConstants
import java.io.IOException
import java.net.BindException
import java.net.NoRouteToHostException
import java.net.SocketException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import javax.net.ssl.SSLException

/** What an error of Java's sockets means. */
internal fun reason(error: IOException): SocketsError {
    val message = error.message ?: error.toString()
    val number = generateSequence<Throwable>(error) { it.cause }
        .filterIsInstance<ErrnoException>().firstOrNull()?.errno
    return when {
        error is SocketTimeoutException || number == OsConstants.ETIMEDOUT -> SocketsError.TimedOut()

        error is SSLException -> SocketsError.NotTrusted(message)

        error is UnknownHostException || error is NoRouteToHostException -> SocketsError.Unreachable(message)

        number == OsConstants.ECONNREFUSED -> SocketsError.Refused()

        number == OsConstants.EHOSTUNREACH || number == OsConstants.ENETUNREACH -> SocketsError.Unreachable(
            message
        )

        number == OsConstants.EACCES || number == OsConstants.EPERM -> SocketsError.NotAllowed(message)

        number == OsConstants.ECONNRESET || number == OsConstants.EPIPE -> SocketsError.Closed()

        error is SocketException && "closed" in message.lowercase() -> SocketsError.Closed()

        else -> SocketsError.Failed(message)
    }
}

/** Binds with [bind], whose error does not say that the port is taken in a way of its own. */
internal inline fun <T> T.binding(bind: T.() -> Unit) = try {
    bind()
} catch (error: BindException) {
    throw if ("EADDRINUSE" in error.message.orEmpty()) SocketsError.PortInUse() else reason(error)
}
