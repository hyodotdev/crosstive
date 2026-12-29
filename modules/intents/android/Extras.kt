package io.github.hyodotdev.crosstive.intents

import android.net.Uri
import android.os.Bundle
import io.github.hyodotdev.crosstive.Json

/** Values for another app, with the types Android's own screens read. */
internal fun Map<String, Json>.toBundle(): Bundle = Bundle().also { bundle ->
    for ((name, value) in this) {
        when (value) {
            Json.Null -> {
                Unit
            }

            is Json.Bool -> {
                bundle.putBoolean(name, value.value)
            }

            is Json.String -> {
                bundle.putString(name, value.value)
            }

            is Json.Object -> {
                bundle.putBundle(name, value.entries.toBundle())
            }

            is Json.Number -> {
                when (val number = value.toNumber()) {
                    is Int -> bundle.putInt(name, number)
                    is Long -> bundle.putLong(name, number)
                    else -> bundle.putDouble(name, number.toDouble())
                }
            }

            is Json.Array -> {
                val texts = value.items.filterIsInstance<Json.String>().map { it.value }
                val numbers = value.items.filterIsInstance<Json.Number>().map { it.toNumber() }
                val size = value.items.size
                if (texts.size != size && numbers.size != size) {
                    throw IntentsError.InvalidInput(
                        "The list `$name` holds something else than only texts or only numbers."
                    )
                }
                when {
                    texts.size == size -> bundle.putStringArray(name, texts.toTypedArray())

                    numbers.all { it is Int } -> bundle.putIntegerArrayList(
                        name,
                        ArrayList(numbers.map { it.toInt() })
                    )

                    numbers.none { it is Double } -> bundle.putLongArray(
                        name,
                        numbers.map { it.toLong() }.toLongArray()
                    )

                    else -> bundle.putDoubleArray(name, numbers.map { it.toDouble() }.toDoubleArray())
                }
            }
        }
    }
}

private fun Json.Number.toNumber(): Number = when {
    value % 1 != 0.0 -> value
    value in Int.MIN_VALUE.toDouble()..Int.MAX_VALUE.toDouble() -> value.toInt()
    else -> value.toLong()
}

/** What another app returned, without the values JSON has no place for. */
internal fun Bundle.toJson(): Map<String, Json> = buildMap {
    for (name in readable { keySet() }.orEmpty()) {
        // The typed getters need the type that only the other app knows.
        @Suppress("DEPRECATION")
        readable { plain(get(name)) }?.let { put(name, Json.from(it)) }
    }
}

/** What [read] gives, or `null` for an object of a class that only the other app has. */
private fun <T> readable(read: () -> T): T? = try {
    read()
} catch (_: RuntimeException) {
    null
}

private fun plain(value: Any?): Any? = when (value) {
    is String, is Boolean, is Number -> value
    is CharSequence, is Uri -> value.toString()
    is Bundle -> value.toJson().mapValues { it.value.toAny() }
    is Array<*> -> value.mapNotNull(::plain)
    is List<*> -> value.mapNotNull(::plain)
    is IntArray -> value.toList()
    is LongArray -> value.toList()
    is DoubleArray -> value.toList()
    else -> null
}
