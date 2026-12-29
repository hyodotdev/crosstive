package io.github.hyodotdev.crosstive.firebaseanalytics

import android.os.Bundle
import io.github.hyodotdev.crosstive.Json

/**
 * Google's collection limits, which the SDK enforces by dropping data without an error.
 * `ios/AnalyticsRules.swift` holds the same rules and messages; change both.
 */
internal object AnalyticsRules {
    private const val NAME_LIMIT = 40
    private const val USER_PROPERTY_NAME_LIMIT = 24
    private const val USER_PROPERTY_VALUE_LIMIT = 36
    private const val TEXT_LIMIT = 100
    private const val PARAMETER_LIMIT = 25
    private const val USER_ID_LIMIT = 256
    private const val ITEM_LIMIT = 200
    private const val ITEMS = "items"

    /** 2^63, the first double beyond `Long`. */
    private const val LONG_END = 9.223372036854775808E18

    private val reservedPrefixes = listOf("firebase_", "google_", "ga_")

    /** The names both SDKs reserve for events they log themselves. */
    private val reservedEvents = """
        ad_activeview ad_click ad_exposure ad_query ad_reward adunit_exposure app_background
        app_clear_data app_exception app_remove app_store_refund app_store_subscription_cancel
        app_store_subscription_convert app_store_subscription_renew app_update app_upgrade
        dynamic_link_app_open dynamic_link_app_update dynamic_link_first_open error first_open
        first_visit notification_dismiss notification_foreground notification_open
        notification_receive os_update session_start session_start_with_rollout user_engagement
    """.trim().split(Regex("\\s+")).toSet()

    private val reservedUserProperties = setOf("first_open_time", "last_deep_link_referrer", "user_id")

    /** The parameters of the event [name]; a `null` value leaves the parameter out. */
    fun event(name: String, params: Map<String, Json>): Bundle {
        checkName(name, "event name", NAME_LIMIT)
        if (name in reservedEvents) invalid("`$name` is an event name Analytics reserves.")
        val bundle = Bundle()
        for ((key, value) in params) {
            checkName(key, "parameter name", NAME_LIMIT)
            if (key == ITEMS && value is Json.Array) {
                bundle.putParcelableArray(key, items(value.items))
            } else {
                put(bundle, key, value)
            }
        }
        checkCount(bundle.size(), "An event")
        return bundle
    }

    fun screen(name: String, screenClass: String?): Bundle {
        checkText("screen_name", name)
        screenClass?.let { checkText("screen_class", it) }
        return Bundle().apply {
            putString("screen_name", name)
            screenClass?.let { putString("screen_class", it) }
        }
    }

    /** Default parameters, where a `null` value clears the one of that name. */
    fun defaults(params: Map<String, Json>): Bundle {
        val bundle = Bundle()
        for ((key, value) in params) {
            checkName(key, "parameter name", NAME_LIMIT)
            if (value is Json.Null) bundle.putString(key, null) else put(bundle, key, value)
        }
        checkCount(params.values.count { it !is Json.Null }, "The default parameters")
        return bundle
    }

    fun sessionTimeout(timeoutMs: Double) {
        if (!timeoutMs.isFinite() || timeoutMs <= 0) {
            invalid("The session timeout must be a positive number of milliseconds, not $timeoutMs.")
        }
    }

    fun userId(id: String?) {
        if (id == null) return
        if (id.isEmpty()) invalid("The user ID is empty; pass null to remove it.")
        if (length(id) > USER_ID_LIMIT) invalid("The user ID is longer than $USER_ID_LIMIT characters.")
    }

    fun userProperties(properties: Map<String, String?>) {
        for ((name, value) in properties) {
            checkName(name, "user property name", USER_PROPERTY_NAME_LIMIT)
            if (name in reservedUserProperties) invalid("`$name` is a user property Analytics reserves.")
            if (value != null && length(value) > USER_PROPERTY_VALUE_LIMIT) {
                invalid(
                    "The value of the user property `$name` is longer than $USER_PROPERTY_VALUE_LIMIT characters."
                )
            }
        }
    }

    private fun items(items: List<Json>): Array<Bundle> {
        val count = items.size
        if (count > ITEM_LIMIT) invalid("`items` holds $count items; Analytics takes up to $ITEM_LIMIT.")
        return items.map { item ->
            if (item !is Json.Object) invalid("Each of `items` is an object of text and numbers.")
            Bundle().apply {
                for ((key, value) in item.entries) {
                    checkName(key, "item parameter name", NAME_LIMIT)
                    put(this, key, value)
                }
            }
        }.toTypedArray()
    }

    /** Puts text or a number; a whole number as a `Long`, so Analytics counts it as an integer. */
    private fun put(bundle: Bundle, key: String, value: Json) {
        when (value) {
            is Json.Null -> Unit

            is Json.Bool -> bundle.putLong(key, if (value.value) 1 else 0)

            is Json.Number -> {
                val number = value.value
                val whole = number >= -LONG_END && number < LONG_END && number == Math.rint(number)
                if (whole) bundle.putLong(key, number.toLong()) else bundle.putDouble(key, number)
            }

            is Json.String -> {
                checkText(key, value.value)
                bundle.putString(key, value.value)
            }

            is Json.Array, is Json.Object -> invalid(
                "The parameter `$key` is a list or an object; Analytics takes text and numbers, " +
                    "and a list only under `items`."
            )
        }
    }

    private fun checkName(name: String, kind: String, limit: Int) {
        if (name.isEmpty()) invalid("The $kind is empty.")
        val letters = name.all { it in 'a'..'z' || it in 'A'..'Z' || it in '0'..'9' || it == '_' }
        if (!letters || !name[0].isAsciiLetter()) {
            invalid(
                "The $kind `$name` must start with a letter and hold only letters, digits, and underscores."
            )
        }
        if (name.length > limit) invalid("The $kind `$name` is longer than $limit characters.")
        reservedPrefixes.firstOrNull { name.startsWith(it) }?.let {
            invalid("The $kind `$name` starts with `$it`, which Analytics reserves.")
        }
    }

    private fun checkText(key: String, text: String) {
        if (length(text) > TEXT_LIMIT) invalid("The value of `$key` is longer than $TEXT_LIMIT characters.")
    }

    private fun checkCount(count: Int, what: String) {
        if (count > PARAMETER_LIMIT) invalid("$what can have up to $PARAMETER_LIMIT parameters, not $count.")
    }

    private fun Char.isAsciiLetter() = this in 'a'..'z' || this in 'A'..'Z'

    /** Characters as Analytics counts them: Unicode code points. */
    private fun length(text: String) = text.codePointCount(0, text.length)

    private fun invalid(message: String): Nothing = throw FirebaseAnalyticsError.InvalidInput(message)
}
