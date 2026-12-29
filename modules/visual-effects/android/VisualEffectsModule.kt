package io.github.hyodotdev.crosstive.visualeffects

/** The Kotlin implementation of the VisualEffects module. */
class VisualEffectsModule : VisualEffectsSpec {
    override fun isGlassAvailable(): Boolean = false

    override fun isBlurAvailable(): Boolean = Backdrop.canBlur
}
