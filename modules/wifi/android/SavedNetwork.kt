package io.github.hyodotdev.crosstive.wifi

import android.app.Activity
import android.content.Intent
import android.net.wifi.WifiNetworkSuggestion
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResult
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult
import androidx.annotation.RequiresApi
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import io.github.hyodotdev.crosstive.Crosstive
import java.util.UUID
import kotlin.coroutines.resume
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext

/** Shows the system's question whether to save [network]. */
@RequiresApi(Build.VERSION_CODES.R)
internal suspend fun saveNetwork(network: WifiCredentials): Boolean {
    val suggestion = WifiNetworkSuggestion.Builder()
        .setSsid(network.name)
        .setIsHiddenSsid(network.isHidden == true)
        .apply {
            val password = network.password ?: return@apply
            when (network.securityAndroid) {
                WifiSecurity.WPA3 -> setWpa3Passphrase(password)
                WifiSecurity.WPA2, null -> setWpa2Passphrase(password)
            }
        }
        .build()
    val list = Bundle()
    list.putParcelableArrayList(Settings.EXTRA_WIFI_NETWORK_LIST, arrayListOf(suggestion))
    val result = show(Intent(Settings.ACTION_WIFI_ADD_NETWORKS).putExtras(list))
        ?: throw WifiError.Failed("Android replaced the app's activity and lost the result.")
    if (result.resultCode != Activity.RESULT_OK) return false
    val code = result.data?.getIntegerArrayListExtra(Settings.EXTRA_WIFI_NETWORK_RESULT_LIST)?.firstOrNull()
    return when (code) {
        null, Settings.ADD_WIFI_RESULT_SUCCESS, Settings.ADD_WIFI_RESULT_ALREADY_EXISTS -> true
        else -> throw WifiError.Failed("Android could not save the network.")
    }
}

/** The screen's result, or `null` when it went away with the activity below it. */
private suspend fun show(intent: Intent): ActivityResult? = withContext(Dispatchers.Main) {
    val activity = Crosstive.currentActivity as? ComponentActivity ?: throw WifiError.Busy()
    suspendCancellableCoroutine { continuation ->
        lateinit var launcher: ActivityResultLauncher<Intent>
        lateinit var destroyed: LifecycleEventObserver

        fun finish(result: ActivityResult?) {
            launcher.unregister()
            activity.lifecycle.removeObserver(destroyed)
            if (continuation.isActive) continuation.resume(result)
        }
        launcher = activity.activityResultRegistry.register(
            "crosstive-wifi-${UUID.randomUUID()}",
            StartActivityForResult()
        ) { finish(it) }
        destroyed = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_DESTROY) finish(null)
        }
        activity.lifecycle.addObserver(destroyed)
        continuation.invokeOnCancellation {
            activity.runOnUiThread {
                launcher.unregister()
                activity.lifecycle.removeObserver(destroyed)
            }
        }
        launcher.launch(intent)
    }
}
