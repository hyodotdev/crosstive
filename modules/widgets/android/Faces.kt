package io.github.hyodotdev.crosstive.widgets

import android.net.Uri

private val COLOR = Regex("#[0-9A-Fa-f]{6}")

/**
 * The face for a size at a time: the latest that names the size, or else the
 * latest that names none. Of two for the same time the later in the list counts.
 */
internal fun List<WidgetFace>.faceFor(size: WidgetSize, now: Long): WidgetFace? {
    val come = filter { (it.fromMs ?: 0.0) <= now }
    val own = come.filter { it.sizes?.contains(size) == true }
    return own.ifEmpty { come.filter { it.sizes == null } }.asReversed().maxByOrNull { it.fromMs ?: 0.0 }
}

/** The next time that something other than a running time changes. */
internal fun List<WidgetFace>.nextChange(now: Long): Long? {
    val ends = flatMap { it.rows }.flatMap { it.items }.mapNotNull { it.untilMs }
    return (mapNotNull { it.fromMs } + ends).map { it.toLong() }.filter { it > now }.minOrNull()
}

/** The same rules as `check` in the Swift implementation. */
internal fun List<WidgetFace>.check() {
    require(isNotEmpty(), "There is no face.")
    for (face in this) {
        require(face.sizes?.isEmpty() != true, "`sizes` is empty.")
        require(isColor(face.background), "`background` is not a `#RRGGBB`.")
        require(isColor(face.backgroundDark), "`backgroundDark` is not a `#RRGGBB`.")
        require(isLink(face.url), "`${face.url}` is not a URL.")
        face.rows.flatMap { it.items }.forEach { it.check() }
    }
}

private fun WidgetItem.check() {
    val kinds = listOf(text, symbol ?: imageUri, untilMs, sinceMs, progress).count { it != null }
    require(
        kinds == 1,
        "An item needs one of `text`, `symbol`, `imageUri`, `untilMs`, `sinceMs`, and `progress`."
    )
    require(progress?.let { it in 0.0..1.0 } != false, "`progress` goes from 0 to 1.")
    require(size?.let { it in 1.0..400.0 } != false, "`size` goes from 1 to 400.")
    require(lines != 0u, "`lines` is 1 or more.")
    require(isColor(color), "`color` is not a `#RRGGBB`.")
    require(isColor(colorDark), "`colorDark` is not a `#RRGGBB`.")
    require(isLink(url), "`$url` is not a URL.")
}

private fun require(holds: Boolean, message: String) {
    if (!holds) throw WidgetsError.InvalidContent(message)
}

private fun isColor(text: String?) = text?.matches(COLOR) != false

private fun isLink(text: String?) = text == null || Uri.parse(text).scheme != null
