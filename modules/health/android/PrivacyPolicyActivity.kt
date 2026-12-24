package io.github.hyodotdev.crosstive.health

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.util.Log

/** Opens the app's privacy policy when Health Connect asks for it. */
class PrivacyPolicyActivity : Activity() {
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        // The app sets it in `android.values`; its resources are not known when the module is compiled.
        val id = resources.getIdentifier("health_privacy_policy", "string", packageName)
        val link = if (id == 0) "" else getString(id)
        try {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(link)))
        } catch (error: ActivityNotFoundException) {
            Log.w("Crosstive", "No app opens the privacy policy `$link`", error)
        }
        finish()
    }
}
