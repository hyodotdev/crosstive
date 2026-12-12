package io.github.hyodotdev.crosstive.application

import android.content.pm.PackageInfo
import android.os.Build
import io.github.hyodotdev.crosstive.Crosstive

/** The Kotlin implementation of the Application module. */
class ApplicationModule : ApplicationSpec {
    private val info: PackageInfo
        get() = Crosstive.applicationContext.run { packageManager.getPackageInfo(packageName, 0) }

    override fun id(): String = Crosstive.applicationContext.packageName

    override fun version(): String = info.versionName.orEmpty()

    override fun build(): String = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        info.longVersionCode.toString()
    } else {
        @Suppress("DEPRECATION")
        info.versionCode.toString()
    }
}
