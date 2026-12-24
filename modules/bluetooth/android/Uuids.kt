package io.github.hyodotdev.crosstive.bluetooth

import java.util.UUID

private const val STANDARD = "-0000-1000-8000-00805f9b34fb"

/** The UUID of a long or a short text, or nothing for another text. */
internal fun uuidOf(text: String): UUID? {
    val long = when (text.length) {
        4 -> "0000$text$STANDARD"
        8 -> "$text$STANDARD"
        else -> text
    }
    return if (UUID_TEXT.matches(long)) UUID.fromString(long) else null
}

private val UUID_TEXT = Regex("[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}")

/** In lower case, and short for the ones that the Bluetooth standard defines. */
internal val UUID.text: String
    get() {
        val long = toString()
        return if (long.endsWith(STANDARD)) long.removeSuffix(STANDARD).removePrefix("0000") else long
    }
