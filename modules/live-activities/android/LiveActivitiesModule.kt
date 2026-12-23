package io.github.hyodotdev.crosstive.liveactivities

import android.Manifest
import android.os.Build
import io.github.hyodotdev.crosstive.Crosstive
import io.github.hyodotdev.crosstive.PermissionAccess
import java.util.UUID
import kotlinx.coroutines.flow.Flow

/** The Kotlin implementation of the LiveActivities module. */
class LiveActivitiesModule : LiveActivitiesSpec {
    override suspend fun permission(): LiveActivityPermission = when {
        LiveUpdates.allowed() -> LiveActivityPermission.GRANTED

        Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            Crosstive.permissionAccess(Manifest.permission.POST_NOTIFICATIONS) ==
            PermissionAccess.NOT_ASKED -> LiveActivityPermission.NOT_ASKED

        else -> LiveActivityPermission.DENIED
    }

    override suspend fun requestPermission(): LiveActivityPermission {
        if (permission() == LiveActivityPermission.NOT_ASKED) {
            Crosstive.requestPermissions(Manifest.permission.POST_NOTIFICATIONS)
        }
        return permission()
    }

    override suspend fun start(content: LiveActivityContent, options: StartOptions): String {
        val id = options.id ?: UUID.randomUUID().toString()
        LiveUpdates.show(id, content, alert = false)
        return id
    }

    override suspend fun update(id: String, content: LiveActivityContent, options: UpdateOptions) {
        if (id !in LiveUpdates.running()) throw LiveActivitiesError.NotRunning()
        LiveUpdates.show(id, content, alert = options.alert == true)
    }

    override suspend fun end(id: String, options: EndOptions) {
        if (id !in LiveUpdates.running()) return
        LiveUpdates.end(id, options.content, options.keepSeconds)
    }

    override suspend fun running(): List<String> = LiveUpdates.running()

    override fun removed(): Flow<RemovedLiveActivity> = LiveUpdates.removals.flow
}
