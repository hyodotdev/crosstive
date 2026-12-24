package io.github.hyodotdev.crosstive

import org.json.JSONArray
import org.json.JSONObject

/**
 * A JSON value, the spec type `crosstive::Json`: what a member takes or
 * returns when the spec does not fix its shape.
 *
 * Numbers are `Double`, as in JavaScript: an integer beyond 2^53 loses
 * precision, and JavaScript receives a NaN or an infinity as `null`.
 */
sealed interface Json {
    data object Null : Json

    data class Bool(val value: Boolean) : Json

    data class Number(val value: Double) : Json

    data class String(val value: kotlin.String) : Json

    data class Array(val items: List<Json>) : Json

    data class Object(val entries: Map<kotlin.String, Json>) : Json

    /**
     * The value as plain Kotlin: `null`, `Boolean`, `Double`, `String`,
     * `List<Any?>`, or `Map<String, Any?>`, for the SDKs that take those.
     */
    fun toAny(): Any? = when (this) {
        Null -> null
        is Bool -> value
        is Number -> value
        is String -> value
        is Array -> items.map { it.toAny() }
        is Object -> entries.mapValues { it.value.toAny() }
    }

    companion object {
        /** Arrays and objects nest at most this deep on the way in or out. */
        const val MAX_DEPTH = 128

        /**
         * Converts plain Kotlin: `null`, a `Boolean`, any `kotlin.Number`, a
         * `String`, an `Iterable` or an array of these, or a `Map` with string keys.
         * Also what `org.json` reads.
         *
         * @throws IllegalArgumentException when `value` holds anything else.
         */
        fun from(value: Any?): Json = when (value) {
            null, JSONObject.NULL -> Null

            is Json -> value

            is Boolean -> Bool(value)

            is kotlin.Number -> Number(value.toDouble())

            is kotlin.String -> String(value)

            is Iterable<*> -> Array(value.map(::from))

            is kotlin.Array<*> -> Array(value.map(::from))

            is JSONArray -> Array(List(value.length()) { from(value.opt(it)) })

            is JSONObject -> Object(value.keys().asSequence().associateWith { from(value.opt(it)) })

            is Map<*, *> -> Object(
                value.entries.associate { (key, item) ->
                    require(key is kotlin.String) { "A JSON object key must be a String, not $key." }
                    key to from(item)
                }
            )

            else -> throw IllegalArgumentException("${value::class.java.name} is not a JSON value.")
        }
    }
}
