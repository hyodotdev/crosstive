package io.github.hyodotdev.crosstive.textrecognition

import android.net.Uri
import com.google.android.gms.tasks.Task
import com.google.mlkit.common.MlKitException
import com.google.mlkit.vision.text.Text
import com.google.mlkit.vision.text.TextRecognition
import io.github.hyodotdev.crosstive.Crosstive
import java.util.Locale
import kotlin.coroutines.resume
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the TextRecognition module. */
class TextRecognitionModule : TextRecognitionSpec {
    private val context get() = Crosstive.applicationContext

    override suspend fun read(uri: String, options: ReadOptions?): RecognizedText {
        val asked = options?.languages?.takeIf { it.isNotEmpty() }
        val known = (asked ?: deviceLanguages()).mapNotNull(Script::of)
        if (known.isEmpty() && asked != null) throw TextRecognitionError.UnsupportedLanguage()
        // Every script's reader also reads Latin letters.
        val script = known.firstOrNull { it != Script.LATIN } ?: Script.LATIN
        val picture = withContext(Dispatchers.IO) { Picture.open(context, Uri.parse(uri)) }
        val input = picture.input() ?: return RecognizedText("", emptyList())
        val reader = TextRecognition.getClient(script.options())
        try {
            Models.install(context, reader)
            val found = reader.process(input).finished().run {
                exception?.let { throw reason(it) }
                result
            }
            val lines = found.textBlocks.flatMap { it.lines }.map { line(it, picture.scale) }
            return RecognizedText(lines.joinToString("\n") { it.text }, lines)
        } finally {
            reader.close()
        }
    }

    override suspend fun languages(): List<String> = Script.entries.flatMap { it.languages }

    private fun deviceLanguages(): List<String> {
        val locales = context.resources.configuration.locales
        return (0 until locales.size()).map { locales[it].toLanguageTag() }
    }

    private fun line(line: Text.Line, scale: Double): TextLine {
        val box = line.boundingBox
        val frame = TextFrame(
            x = (box?.left ?: 0) * scale,
            y = (box?.top ?: 0) * scale,
            width = (box?.width() ?: 0) * scale,
            height = (box?.height() ?: 0) * scale
        )
        return TextLine(line.text, line.confidence.toDouble(), frame)
    }

    private fun reason(error: Exception): TextRecognitionError =
        if ((error as? MlKitException)?.errorCode == MlKitException.UNAVAILABLE) {
            TextRecognitionError.Unavailable()
        } else {
            TextRecognitionError.Failed(error.message ?: error.toString())
        }
}

/** Waits for the task, whether it succeeded or not. */
internal suspend fun <T> Task<T>.finished(): Task<T> = suspendCancellableCoroutine { continuation ->
    addOnCompleteListener { continuation.resume(it) }
}

/** The letters ML Kit has a reader for, and the languages it reads with it. */
internal enum class Script(val languages: List<String>) {
    LATIN(
        listOf(
            "af", "ca", "cs", "da", "de", "en", "es", "et", "fi", "fil", "fr", "hr", "hu", "id",
            "is", "it", "lt", "lv", "ms", "nl", "no", "pl", "pt", "ro", "sk", "sl", "sq",
            "sr-Latn", "sv", "tr", "vi"
        )
    ),
    CHINESE(listOf("zh")),
    DEVANAGARI(listOf("hi", "mr", "ne")),
    JAPANESE(listOf("ja")),
    KOREAN(listOf("ko"));

    companion object {
        /** The script of the language [tag] names, or `null` when ML Kit does not read it. */
        fun of(tag: String): Script? {
            val locale = Locale.forLanguageTag(tag)
            // Java writes these languages with their former codes.
            val language = when (val code = locale.language) {
                "in" -> "id"
                "tl" -> "fil"
                "nb", "nn" -> "no"
                "sr" -> if (locale.script == "Latn") "sr-Latn" else return null
                else -> code
            }
            return entries.firstOrNull { language in it.languages }
        }
    }
}
