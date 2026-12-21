package io.github.hyodotdev.crosstive

import java.util.concurrent.ConcurrentHashMap
import kotlin.coroutines.EmptyCoroutineContext
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.launch

/**
 * A member's own error on its way to JavaScript. Generated bridges throw it
 * with the error in the wire format; any other exception is reported as an
 * internal failure.
 */
class ModuleFailure(@JvmField val payload: ByteArray) : RuntimeException()

/** Callbacks into the C++ side of a module. C++ registers them before the first call. */
object Native {
    private const val OK = 0
    private const val MODULE_ERROR = 1
    private const val INTERNAL_ERROR = 2

    @JvmStatic
    private external fun complete(context: Long, done: Long, status: Int, payload: ByteArray)

    @JvmStatic
    private external fun emit(context: Long, emit: Long, payload: ByteArray)

    /** The message JavaScript receives for an exception the spec does not describe. */
    @JvmStatic
    fun describe(error: Throwable): ByteArray = error.toString().encodeToByteArray()

    /** Reports the result of an async member, exactly once. */
    internal suspend fun settle(context: Long, done: Long, member: suspend () -> ByteArray) {
        try {
            val payload = member()
            complete(context, done, OK, payload)
        } catch (failure: ModuleFailure) {
            complete(context, done, MODULE_ERROR, failure.payload)
        } catch (error: Throwable) {
            complete(context, done, INTERNAL_ERROR, describe(error))
        }
    }

    internal fun send(context: Long, emit: Long, payload: ByteArray) = emit(context, emit, payload)
}

/**
 * Starts the async members of one module in the order JavaScript called them,
 * away from the JavaScript thread: a member runs up to its first suspension
 * before the next one starts.
 */
class CallOrder {
    private val entry = Dispatchers.Default.limitedParallelism(1)

    /** Runs an async member and reports its result exactly once. */
    fun launch(context: Long, done: Long, member: suspend () -> ByteArray) =
        start { Native.settle(context, done, member) }

    internal fun start(member: suspend () -> Unit) {
        entry.dispatch(EmptyCoroutineContext) {
            // Undispatched: the member starts here, in turn, and resumes on any thread.
            Crosstive.scope.launch(start = CoroutineStart.UNDISPATCHED) { member() }
        }
    }
}

/** The running sources of one event, keyed by the host's context. */
class EventSources {
    private val jobs = ConcurrentHashMap<Long, Job>()

    /** Forwards every value of [flow] to the host until [unsubscribe]. */
    fun <T> subscribe(context: Long, emit: Long, flow: Flow<T>, write: WireWriter.(T) -> Unit) {
        // Undispatched: the source is collected when this returns, so an event
        // the next call causes is not lost.
        jobs[context] = Crosstive.scope.launch(start = CoroutineStart.UNDISPATCHED) {
            flow.collect { value -> Native.send(context, emit, encode { write(value) }) }
        }
    }

    /** Cancels the collection started for [context], which stops its source. */
    fun unsubscribe(context: Long) {
        jobs.remove(context)?.cancel()
    }
}
