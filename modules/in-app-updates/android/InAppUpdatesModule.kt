package io.github.hyodotdev.crosstive.inappupdates

import android.app.Activity
import com.google.android.gms.tasks.Task
import com.google.android.play.core.appupdate.AppUpdateInfo
import com.google.android.play.core.appupdate.AppUpdateManager
import com.google.android.play.core.appupdate.AppUpdateManagerFactory
import com.google.android.play.core.appupdate.AppUpdateOptions
import com.google.android.play.core.install.InstallStateUpdatedListener
import com.google.android.play.core.install.model.AppUpdateType
import com.google.android.play.core.install.model.InstallStatus
import com.google.android.play.core.install.model.UpdateAvailability
import io.github.hyodotdev.crosstive.Crosstive
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the InAppUpdates module. */
class InAppUpdatesModule : InAppUpdatesSpec {
    private val manager: AppUpdateManager by lazy {
        AppUpdateManagerFactory.create(Crosstive.applicationContext)
    }

    override suspend fun check(): Update? {
        val info = manager.appUpdateInfo.result()
        val state = when {
            info.installStatus() == InstallStatus.DOWNLOADED -> UpdateState.DOWNLOADED

            info.updateAvailability() == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS ->
                UpdateState.INTERRUPTED

            info.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE -> UpdateState.AVAILABLE

            else -> return null
        }
        return Update(
            state = state,
            priority = info.updatePriority().toUInt(),
            immediateAllowed = info.isUpdateTypeAllowed(AppUpdateType.IMMEDIATE),
            flexibleAllowed = info.isUpdateTypeAllowed(AppUpdateType.FLEXIBLE)
        )
    }

    override suspend fun start(flow: UpdateFlow): Boolean {
        // The information from a check can start one flow only, so it is asked for again.
        val info = manager.appUpdateInfo.result()
        return when (ask(info, flow).result()) {
            Activity.RESULT_OK -> true
            Activity.RESULT_CANCELED -> false
            else -> throw InAppUpdatesError.Failed("The update did not start.")
        }
    }

    private suspend fun ask(info: AppUpdateInfo, flow: UpdateFlow): Task<Int> =
        withContext(Dispatchers.Main) {
            val activity = Crosstive.currentActivity ?: throw InAppUpdatesError.NotVisible()
            val type = when (flow) {
                UpdateFlow.IMMEDIATE -> AppUpdateType.IMMEDIATE
                UpdateFlow.FLEXIBLE -> AppUpdateType.FLEXIBLE
            }
            manager.startUpdateFlow(info, activity, AppUpdateOptions.defaultOptions(type))
        }

    override suspend fun install() {
        manager.completeUpdate().result()
    }

    override fun progress(): Flow<UpdateProgress> = callbackFlow {
        val listener = InstallStateUpdatedListener { state ->
            when (state.installStatus()) {
                InstallStatus.DOWNLOADED -> trySend(UpdateProgress.DOWNLOADED)
                InstallStatus.CANCELED -> trySend(UpdateProgress.CANCELED)
                InstallStatus.FAILED -> trySend(UpdateProgress.FAILED)
                else -> Unit
            }
        }
        manager.registerListener(listener)
        awaitClose { manager.unregisterListener(listener) }
    }

    private suspend fun <T> Task<T>.result(): T = suspendCancellableCoroutine { continuation ->
        addOnSuccessListener { continuation.resume(it) }
        addOnFailureListener { continuation.resumeWithException(InAppUpdatesError.Failed(it.toString())) }
    }
}
