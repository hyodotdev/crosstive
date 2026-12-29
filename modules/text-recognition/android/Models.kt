package io.github.hyodotdev.crosstive.textrecognition

import android.content.Context
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import com.google.android.gms.common.api.OptionalModuleApi
import com.google.android.gms.common.moduleinstall.InstallStatusListener
import com.google.android.gms.common.moduleinstall.ModuleInstall
import com.google.android.gms.common.moduleinstall.ModuleInstallRequest
import com.google.android.gms.common.moduleinstall.ModuleInstallStatusUpdate.InstallState
import com.google.mlkit.vision.text.TextRecognizerOptionsInterface
import com.google.mlkit.vision.text.chinese.ChineseTextRecognizerOptions
import com.google.mlkit.vision.text.devanagari.DevanagariTextRecognizerOptions
import com.google.mlkit.vision.text.japanese.JapaneseTextRecognizerOptions
import com.google.mlkit.vision.text.korean.KoreanTextRecognizerOptions
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import kotlinx.coroutines.CompletableDeferred

internal fun Script.options(): TextRecognizerOptionsInterface = when (this) {
    Script.LATIN -> TextRecognizerOptions.DEFAULT_OPTIONS
    Script.CHINESE -> ChineseTextRecognizerOptions.Builder().build()
    Script.DEVANAGARI -> DevanagariTextRecognizerOptions.Builder().build()
    Script.JAPANESE -> JapaneseTextRecognizerOptions.Builder().build()
    Script.KOREAN -> KoreanTextRecognizerOptions.Builder().build()
}

/** The models that Google Play services downloads and shares between apps. */
internal object Models {
    /** Returns once the model of [reader] is on the device. Throws when it cannot come. */
    suspend fun install(context: Context, reader: OptionalModuleApi) {
        val installer = ModuleInstall.getClient(context)
        val manager = context.getSystemService(ConnectivityManager::class.java)
        // `null` once the model is there, else why it is not.
        val installed = CompletableDeferred<TextRecognitionError?>()
        val listener = InstallStatusListener { update ->
            when (update.installState) {
                InstallState.STATE_COMPLETED -> installed.complete(null)

                // Without a connection Google Play services pauses until there is one again.
                InstallState.STATE_DOWNLOAD_PAUSED -> installed.complete(TextRecognitionError.Network())

                InstallState.STATE_CANCELED, InstallState.STATE_FAILED -> installed.complete(
                    if (manager.isOnline()) {
                        TextRecognitionError.Failed(
                            "Google Play services could not install the reader: ${update.errorCode}."
                        )
                    } else {
                        TextRecognitionError.Network()
                    }
                )
            }
        }
        val connection = object : ConnectivityManager.NetworkCallback() {
            override fun onLost(network: Network) {
                installed.complete(TextRecognitionError.Network())
            }
        }
        manager.registerDefaultNetworkCallback(connection)
        val request = ModuleInstallRequest.newBuilder().addApi(reader).setListener(listener).build()
        try {
            val answer = installer.installModules(request).finished()
            if (!answer.isSuccessful) throw TextRecognitionError.Unavailable()
            if (answer.result.areModulesAlreadyInstalled()) return
            if (!manager.isOnline()) throw TextRecognitionError.Network()
            installed.await()?.let { throw it }
        } finally {
            manager.unregisterNetworkCallback(connection)
            installer.unregisterListener(listener)
        }
    }

    private fun ConnectivityManager.isOnline() = getNetworkCapabilities(activeNetwork)
        ?.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) == true
}
