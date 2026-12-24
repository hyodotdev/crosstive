package io.github.hyodotdev.crosstive.barcodescanner

/** Reports a code once while it stays, and again after it was gone for a second. */
internal class Sightings {
    private val seen = HashMap<Pair<BarcodeFormat, String>, Long>()

    /** Whether the code is new at [now], in milliseconds of a clock that never goes back. */
    fun isNew(code: Pair<BarcodeFormat, String>, now: Long): Boolean {
        seen.values.removeAll { now - it >= 1000 }
        return seen.put(code, now) == null
    }
}
