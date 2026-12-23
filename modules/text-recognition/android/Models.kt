package io.github.hyodotdev.crosstive.textrecognition

import android.content.Context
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
        val installed = CompletableDeferred<Boolean>()
        val listener = InstallStatusListener { update ->
            when (update.installState) {
                InstallState.STATE_COMPLETED -> installed.complete(true)
                InstallState.STATE_CANCELED, InstallState.STATE_FAILED -> installed.complete(false)
            }
        }
        val request = ModuleInstallRequest.newBuilder().addApi(reader).setListener(listener).build()
        val answer = installer.installModules(request).finished()
        try {
            if (!answer.isSuccessful) throw TextRecognitionError.Unavailable()
            if (answer.result.areModulesAlreadyInstalled()) return
            if (!installed.await()) throw TextRecognitionError.Unavailable()
        } finally {
            installer.unregisterListener(listener)
        }
    }
}
