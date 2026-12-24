package io.github.hyodotdev.crosstive.backgroundtasks

import android.content.Context
import android.util.Log
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import io.github.hyodotdev.crosstive.Broadcast
import io.github.hyodotdev.crosstive.Crosstive
import java.util.UUID
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.withTimeoutOrNull

/** One run of a task. WorkManager starts it, also in a process without an activity, and stops it after 10 minutes. */
class RunWorker(context: Context, parameters: WorkerParameters) : CoroutineWorker(context, parameters) {
    override suspend fun doWork(): Result {
        val name = inputData.getString(NAME) ?: return Result.failure()
        // Every run of a periodic task has the worker's one `id`, so it gets its own.
        Runs.run(BackgroundRun(UUID.randomUUID().toString(), name))
        // Also for a periodic task that did nothing: it runs again at its next time.
        return Result.success()
    }

    companion object {
        const val NAME = "name"
    }
}

/** The runs in progress, which workers start and JavaScript finishes. */
internal object Runs {
    private class Run(val value: BackgroundRun) {
        val reported = CompletableDeferred<Unit>()
        val finished = CompletableDeferred<Unit>()
    }

    private val runs = MutableStateFlow<List<Run>>(emptyList())
    val expiring = Broadcast<BackgroundRun>()

    /** Every run that is not finished, each once, also those from before the listener. */
    val started: Flow<BackgroundRun> = flow {
        val seen = mutableSetOf<String>()
        runs.collect { all ->
            for (run in all) {
                if (seen.add(run.value.id)) {
                    emit(run.value)
                    run.reported.complete(Unit)
                }
            }
        }
    }

    /** Returns once JavaScript finished the run. */
    suspend fun run(value: BackgroundRun) {
        val run = Run(value)
        runs.update { it + run }
        try {
            Crosstive.withJavaScript {
                if (withTimeoutOrNull(LISTENER_TIMEOUT_MS) { run.reported.await() } == null) {
                    Log.e(
                        TAG,
                        "Nothing listens to BackgroundTasks.onStarted. Listen in a file index.js imports."
                    )
                } else {
                    run.finished.await()
                }
            }
        } catch (error: CancellationException) {
            // Android takes the time back, and the process usually lives on for a moment.
            expiring.send(value)
            throw error
        } finally {
            runs.update { it - run }
        }
    }

    fun finish(id: String) {
        runs.value.firstOrNull { it.value.id == id }?.finished?.complete(Unit)
    }

    private const val TAG = "CrosstiveBackground"

    /** How long JavaScript may take to start and listen. */
    private const val LISTENER_TIMEOUT_MS = 60_000L
}
