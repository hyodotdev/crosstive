package io.github.hyodotdev.crosstive.imagepicker

import androidx.core.content.FileProvider

/** Lets the camera app and the crop screen write a file. Its own class, so no other library's replaces it. */
class CaptureFileProvider : FileProvider()
