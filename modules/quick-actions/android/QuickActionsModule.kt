package io.github.hyodotdev.crosstive.quickactions

import android.content.Context
import android.content.Intent
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.PersistableBundle
import androidx.core.content.IntentCompat
import androidx.core.content.pm.ShortcutInfoCompat
import androidx.core.content.pm.ShortcutManagerCompat
import androidx.core.graphics.drawable.IconCompat
import io.github.hyodotdev.crosstive.Broadcast
import io.github.hyodotdev.crosstive.Crosstive
import java.io.IOException
import java.net.URL
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the QuickActions module. */
class QuickActionsModule : QuickActionsSpec {
    private val context: Context get() = Crosstive.applicationContext

    /** Pictures take a moment to load, and the last call counts. */
    private val turn = Mutex()

    /** Keeps the action that started the app until JavaScript listens. */
    private val chosenActions = Broadcast<ChosenAction>(waits = true)

    init {
        Crosstive.onIntent { intent ->
            val id = intent.getStringExtra(ID) ?: return@onIntent
            // The system keeps shortcuts on disk, where only this kind of bundle fits.
            val data = IntentCompat.getParcelableExtra(intent, DATA, PersistableBundle::class.java)
                ?: PersistableBundle.EMPTY
            chosenActions.send(ChosenAction(id, data.keySet().associateWith { data.getString(it).orEmpty() }))
            ShortcutManagerCompat.reportShortcutUsed(context, id)
        }
    }

    override suspend fun set(actions: List<QuickAction>) = turn.withLock {
        withContext(Dispatchers.IO) { show(actions) }
    }

    private fun show(actions: List<QuickAction>) {
        val limit = ShortcutManagerCompat.getMaxShortcutCountPerActivity(context)
        if (actions.size > limit) throw QuickActionsError.TooMany(limit.toUInt())
        val shortcuts = actions.mapIndexed { rank, action -> shortcut(action, rank) }
        if (!ShortcutManagerCompat.setDynamicShortcuts(context, shortcuts)) {
            throw QuickActionsError.Failed("Android refused the quick actions.")
        }
    }

    override fun chosen(): Flow<ChosenAction> = chosenActions.flow

    private fun shortcut(action: QuickAction, rank: Int): ShortcutInfoCompat {
        if (action.id.isEmpty()) throw QuickActionsError.InvalidInput("An `id` is empty.")
        if (action.title.isEmpty()) throw QuickActionsError.InvalidInput("A `title` is empty.")
        val data = PersistableBundle()
        action.data?.forEach { (key, value) -> data.putString(key, value) }
        val intent = Crosstive.launchIntent()
            ?: throw QuickActionsError.Failed("The app has no screen to open.")
        intent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP).putExtra(ID, action.id).putExtra(DATA, data)
        val shortcut = ShortcutInfoCompat.Builder(context, action.id)
            .setShortLabel(action.title)
            .setIntent(intent)
            .setRank(rank)
        action.subtitle?.let { shortcut.setLongLabel("${action.title}: $it") }
        action.imageUriAndroid?.let { shortcut.setIcon(icon(it)) }
        return shortcut.build()
    }

    /** A drawable of the app, a file, or, from the development server, a download. */
    private fun icon(uri: String): IconCompat {
        val drawable = context.resources.getIdentifier(uri, "drawable", context.packageName)
        if (drawable != 0) return IconCompat.createWithResource(context, drawable)
        val picture = try {
            val stream = if (uri.startsWith("http")) {
                val connection = URL(uri).openConnection()
                connection.connectTimeout = TIMEOUT_MS
                connection.readTimeout = TIMEOUT_MS
                connection.getInputStream()
            } else {
                context.contentResolver.openInputStream(Uri.parse(uri))
            }
            stream?.use(BitmapFactory::decodeStream)
        } catch (error: IOException) {
            null
        } catch (error: SecurityException) {
            null
        }
        return IconCompat.createWithBitmap(picture ?: throw QuickActionsError.Unreadable())
    }

    private companion object {
        const val ID = "crosstive.quick-action.id"
        const val DATA = "crosstive.quick-action.data"
        const val TIMEOUT_MS = 30_000
    }
}
