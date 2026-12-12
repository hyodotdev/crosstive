# Added to the app that uses Crosstive. Native code finds the runtime and every
# module's bridge by name, so R8 must not rename or remove them.
-keep class io.github.hyodotdev.crosstive.** { *; }
