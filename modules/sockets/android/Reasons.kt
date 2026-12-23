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

private val BROKEN = setOf(OsConstants.ECONNRESET, OsConstants.ECONNABORTED, OsConstants.EPIPE)
private val BROKEN_WORDS = listOf("closed", "reset", "broken pipe", "connection abort")

private val Throwable.causes get() = generateSequence(this) { it.cause }

/** Whether the time was up, also where TLS tells it in its own words. */
internal val IOException.isLate get() = causes.any { it is SocketTimeoutException }

/** What an error of Java's sockets means. The setup of TLS tells its own errors apart. */
internal fun reason(error: IOException): SocketsError {
    val message = error.message ?: error.toString()
    val number = error.causes.filterIsInstance<ErrnoException>().firstOrNull()?.errno
    return when {
        error.isLate || number == OsConstants.ETIMEDOUT -> SocketsError.TimedOut()

        error is UnknownHostException || error is NoRouteToHostException -> SocketsError.Unreachable(message)

        number == OsConstants.ECONNREFUSED -> SocketsError.Refused()

        number == OsConstants.EHOSTUNREACH || number == OsConstants.ENETUNREACH -> SocketsError.Unreachable(
            message
        )

        number == OsConstants.EACCES || number == OsConstants.EPERM -> SocketsError.NotAllowed(message)

        number in BROKEN || error is SSLException -> SocketsError.Closed()

        // Not every version of Android gives the number.
        error is SocketException && BROKEN_WORDS.any { it in message.lowercase() } -> SocketsError.Closed()

        else -> SocketsError.Failed(message)
    }
}

/** Binds with [bind], whose error does not say that the port is taken in a way of its own. */
internal inline fun <T> T.binding(bind: T.() -> Unit) = try {
    bind()
} catch (error: BindException) {
    throw if ("EADDRINUSE" in error.message.orEmpty()) SocketsError.PortInUse() else reason(error)
}
