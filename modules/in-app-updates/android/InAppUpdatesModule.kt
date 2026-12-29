package io.github.hyodotdev.crosstive.inappupdates

import android.app.Activity
import android.content.Context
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

    private val store by lazy {
        Crosstive.applicationContext.getSharedPreferences("crosstive-in-app-updates", Context.MODE_PRIVATE)
    }

    /** Whether the update that runs started with the flexible flow, also after the app was closed. */
    private var isFlexible: Boolean
        get() = store.getBoolean("flexible", false)
        set(value) = store.edit().putBoolean("flexible", value).apply()

    override suspend fun check(): Update? {
        val info = manager.appUpdateInfo.result()
        val state = when {
            info.installStatus() == InstallStatus.DOWNLOADED -> UpdateState.DOWNLOADED

            // Google Play does not tell which flow it is, and only an immediate one has to go on.
            info.installStatus() in DOWNLOADING && isFlexible -> UpdateState.DOWNLOADING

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
        val before = isFlexible
        // First, since an immediate update ends the app before it answers.
        isFlexible = flow == UpdateFlow.FLEXIBLE
        var started = false
        try {
            val answer = ask(info, flow).result()
            started = answer == Activity.RESULT_OK
            if (!started && answer != Activity.RESULT_CANCELED) {
                throw InAppUpdatesError.Failed("The update did not start.")
            }
            return started
        } finally {
            if (!started) isFlexible = before
        }
    }

    private suspend fun ask(info: AppUpdateInfo, flow: UpdateFlow): Task<Int> =
        withContext(Dispatchers.Main) {
            val activity = Crosstive.currentActivity ?: throw InAppUpdatesError.Busy()
            val type = when (flow) {
                UpdateFlow.IMMEDIATE -> AppUpdateType.IMMEDIATE
                UpdateFlow.FLEXIBLE -> AppUpdateType.FLEXIBLE
            }
            manager.startUpdateFlow(info, activity, AppUpdateOptions.defaultOptions(type))
        }

    override suspend fun install() {
        manager.completeUpdate().result()
    }

    override fun progressed(): Flow<UpdateProgress> = callbackFlow {
        val listener = InstallStateUpdatedListener { install ->
            val state = when (install.installStatus()) {
                in DOWNLOADING -> UpdateProgressState.DOWNLOADING
                InstallStatus.DOWNLOADED -> UpdateProgressState.DOWNLOADED
                InstallStatus.CANCELED -> UpdateProgressState.CANCELLED
                InstallStatus.FAILED -> UpdateProgressState.FAILED
                else -> return@InstallStateUpdatedListener
            }
            val total = install.totalBytesToDownload().takeIf { it > 0 }
            trySend(UpdateProgress(state, install.bytesDownloaded().toDouble(), total?.toDouble()))
        }
        manager.registerListener(listener)
        awaitClose { manager.unregisterListener(listener) }
    }

    private suspend fun <T> Task<T>.result(): T = suspendCancellableCoroutine { continuation ->
        addOnSuccessListener { continuation.resume(it) }
        addOnFailureListener { continuation.resumeWithException(InAppUpdatesError.Failed(it.toString())) }
    }

    private companion object {
        val DOWNLOADING = setOf(InstallStatus.PENDING, InstallStatus.DOWNLOADING)
    }
}
