package io.github.hyodotdev.crosstive.firebasecrashlytics

/** One frame of a JavaScript `stack` text. */
internal data class JavaScriptFrame(
    val function: String,
    val file: String,
    val line: Int?,
    val column: Int?
) {
    /** The function, with the column a source map needs: a release bundle is one line. */
    val symbol: String get() = if (column == null) function else "$function (column $column)"
}

/**
 * Reads the frames of a Hermes, V8 or JavaScriptCore `stack` text, top first.
 * Lines that are no frame, such as the message, are skipped.
 */
internal fun javaScriptFrames(stack: String): List<JavaScriptFrame> = stack.lines().mapNotNull { line ->
    val text = line.trim()
    // Hermes and V8: `at name (location)` or `at location`.
    if (text.startsWith("at ")) {
        val rest = text.removePrefix("at ")
        val open = rest.lastIndexOf(" (")
        return@mapNotNull when {
            rest.endsWith(")") && open >= 0 ->
                javaScriptFrame(rest.substring(0, open), rest.substring(open + 2, rest.length - 1))

            else -> javaScriptFrame("", rest)
        }
    }
    // JavaScriptCore: `name@location`. The message can hold an `@` too, so a
    // frame must name a line or native code.
    val at = text.indexOf('@')
    if (at < 0) return@mapNotNull null
    javaScriptFrame(text.substring(0, at), text.substring(at + 1))
        .takeIf { it.line != null || it.file == "[native code]" }
}

/** A frame from a function name and a `file:line:column` location. */
private fun javaScriptFrame(function: String, location: String): JavaScriptFrame {
    var file = location.removePrefix("address at ")
    val numbers = mutableListOf<Int>()
    while (numbers.size < 2) {
        val colon = file.lastIndexOf(':')
        if (colon < 0) break
        val number = file.substring(colon + 1).toIntOrNull()?.takeIf { it >= 0 } ?: break
        numbers.add(0, number)
        file = file.substring(0, colon)
    }
    return JavaScriptFrame(
        function = function.ifEmpty { "<anonymous>" },
        file = file,
        line = numbers.firstOrNull(),
        column = numbers.getOrNull(1)
    )
}
