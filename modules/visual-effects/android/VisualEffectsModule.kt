package io.github.hyodotdev.crosstive.visualeffects

/** The Kotlin implementation of the VisualEffects module. */
class VisualEffectsModule : VisualEffectsSpec {
    override fun glassAvailable(): Boolean = false

    override fun blurAvailable(): Boolean = Backdrop.canBlur
}
