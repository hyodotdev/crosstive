package io.github.hyodotdev.crosstive.backgroundtasks

import android.app.ActivityManager
import android.os.Build
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.await
import androidx.work.workDataOf
import io.github.hyodotdev.crosstive.Crosstive
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first

/** The Kotlin implementation of the BackgroundTasks module. */
class BackgroundTasksModule : BackgroundTasksSpec {
    private val work get() = WorkManager.getInstance(Crosstive.applicationContext)

    override suspend fun permission(): BackgroundTasksPermission {
        val restricted = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P &&
            Crosstive.applicationContext.getSystemService(ActivityManager::class.java).isBackgroundRestricted
        return if (restricted) BackgroundTasksPermission.DENIED else BackgroundTasksPermission.GRANTED
    }

    override suspend fun schedule(name: String, options: TaskOptions?) {
        val minutes = options?.everyMinutes ?: 60.0
        if (name.isEmpty()) throw BackgroundTasksError.InvalidInput("The name is empty.")
        if (!(minutes >= 15.0 && minutes.isFinite())) {
            throw BackgroundTasksError.InvalidInput("everyMinutes is $minutes; it must be 15 or more.")
        }
        val milliseconds = (minutes * 60_000).toLong()
        val constraints = Constraints.Builder()
            .setRequiresCharging(options?.needsCharging == true)
            .setRequiredNetworkType(
                if (options?.needsNetwork == true) NetworkType.CONNECTED else NetworkType.NOT_REQUIRED
            )
            .build()
        val request = PeriodicWorkRequestBuilder<RunWorker>(milliseconds, TimeUnit.MILLISECONDS)
            .setInitialDelay(milliseconds, TimeUnit.MILLISECONDS)
            .setConstraints(constraints)
            .setInputData(workDataOf(RunWorker.NAME to name))
            .addTag(TAG)
            .addTag(tagOf(name))
            .build()
        // Keeps the time of the next run when nothing changed.
        reporting {
            work.enqueueUniquePeriodicWork(tagOf(name), ExistingPeriodicWorkPolicy.UPDATE, request).await()
        }
    }

    override suspend fun cancel(name: String) {
        // Also ends the runs of `runNow`, which have the same tag.
        work.cancelAllWorkByTag(tagOf(name)).await()
    }

    override suspend fun scheduled(): List<String> = work.getWorkInfosByTagFlow(TAG).first()
        .filterNot { it.state.isFinished }
        .mapNotNull { info -> info.tags.firstOrNull { it.startsWith(PREFIX) }?.removePrefix(PREFIX) }
        .sorted()

    override suspend fun runNow(name: String) {
        if (name !in scheduled()) throw BackgroundTasksError.NotFound()
        val request = OneTimeWorkRequestBuilder<RunWorker>()
            .setInputData(workDataOf(RunWorker.NAME to name))
            .addTag(tagOf(name))
            .build()
        reporting { work.enqueue(request).await() }
    }

    override fun started(): Flow<BackgroundRun> = Runs.started

    override fun expiring(): Flow<BackgroundRun> = Runs.expiring.flow

    override fun finish(id: String) = Runs.finish(id)

    /** WorkManager keeps its list in a database, whose failures it throws as they are. */
    private suspend fun reporting(change: suspend () -> Unit) = try {
        change()
    } catch (error: IllegalStateException) {
        throw BackgroundTasksError.Failed(error.message ?: error.toString())
    }

    private companion object {
        const val TAG = "crosstive.background-tasks"
        const val PREFIX = "$TAG:"

        fun tagOf(name: String) = PREFIX + name
    }
}
