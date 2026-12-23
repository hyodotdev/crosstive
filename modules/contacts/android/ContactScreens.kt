package io.github.hyodotdev.crosstive.contacts

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ContentUris
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.ContactsContract.CommonDataKinds.Email
import android.provider.ContactsContract.CommonDataKinds.Phone
import android.provider.ContactsContract.CommonDataKinds.StructuredName
import android.provider.ContactsContract.Contacts
import android.provider.ContactsContract.Intents.Insert
import android.provider.ContactsPickerSessionContract
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts.StartActivityForResult
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import io.github.hyodotdev.crosstive.Crosstive
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.withContext

/** The system's own contact screens, one at a time. */
internal class ContactScreens(private val reader: ContactReader) {
    /** Held while a screen is open. */
    private val open = Mutex()

    /**
     * Android 17's picker shares the phones and emails of the contact. An
     * older one shares only the row the user chose, so without permission it
     * lists phone numbers, and with it whole contacts, which are then read.
     */
    suspend fun pick(canRead: Boolean): Contact? = whileOpen {
        val isShared = Build.VERSION.SDK_INT >= Build.VERSION_CODES.CINNAMON_BUN
        val intent = when {
            isShared ->
                Intent(ContactsPickerSessionContract.ACTION_PICK_CONTACTS).putStringArrayListExtra(
                    ContactsPickerSessionContract.EXTRA_PICK_CONTACTS_REQUESTED_DATA_FIELDS,
                    arrayListOf(
                        StructuredName.CONTENT_ITEM_TYPE,
                        Phone.CONTENT_ITEM_TYPE,
                        Email.CONTENT_ITEM_TYPE
                    )
                )

            canRead -> Intent(Intent.ACTION_PICK, Contacts.CONTENT_URI)

            else -> Intent(Intent.ACTION_PICK, Phone.CONTENT_URI)
        }
        val chosen = show(intent)?.data ?: return@whileOpen null
        withContext(Dispatchers.IO) { read(chosen, isWhole = !isShared && canRead) }
    }

    private fun read(chosen: Uri, isWhole: Boolean): Contact? = try {
        // `.../contacts/lookup/<key>/<id>`
        if (isWhole) reader.find(ContentUris.parseId(chosen).toString()) else reader.shared(chosen)
    } catch (error: RuntimeException) {
        throw ContactsError.Failed(error.message ?: error.toString())
    }

    /** Opens the contacts app's form, and returns whether it reports a saved contact. */
    suspend fun create(details: ContactDetails): Boolean = whileOpen {
        val intent = Intent(Intent.ACTION_INSERT, Contacts.CONTENT_URI)
            // Without it the app shows the saved contact and never returns to this one.
            .putExtra("finishActivityOnSaveCompleted", true)
            .putExtra(Insert.NAME, ContactText.fullName(details.givenName, details.familyName))
            .putExtra(Insert.COMPANY, details.company?.ifEmpty { null })
            .putExtra(Insert.JOB_TITLE, details.jobTitle?.ifEmpty { null })
            .putParcelableArrayListExtra(Insert.DATA, ArrayList(ContactWriter.lists(details)))
        show(intent) != null
    }

    private suspend fun <T> whileOpen(work: suspend () -> T): T {
        if (!open.tryLock()) throw ContactsError.Busy()
        return try {
            work()
        } finally {
            open.unlock()
        }
    }

    /** Opens a screen and returns its result, or `null` when the user left it. */
    private suspend fun show(intent: Intent): Intent? = withContext(Dispatchers.Main) {
        val activity = Crosstive.currentActivity as? ComponentActivity ?: throw ContactsError.Busy()
        suspendCancellableCoroutine { continuation ->
            lateinit var launcher: ActivityResultLauncher<Intent>
            lateinit var destroyed: LifecycleEventObserver

            fun finish(result: Result<Intent?>) {
                launcher.unregister()
                activity.lifecycle.removeObserver(destroyed)
                if (continuation.isActive) continuation.resumeWith(result)
            }
            launcher = activity.activityResultRegistry.register(
                "crosstive-contacts-${UUID.randomUUID()}",
                StartActivityForResult()
            ) {
                val saved = it.data ?: Intent()
                finish(Result.success(saved.takeIf { _ -> it.resultCode == Activity.RESULT_OK }))
            }
            // A recreated activity never receives the result, and the screen would stay busy.
            destroyed = LifecycleEventObserver { _, event ->
                if (event == Lifecycle.Event.ON_DESTROY) {
                    finish(
                        Result.failure(
                            ContactsError.Failed("Android replaced the app's activity and lost the result.")
                        )
                    )
                }
            }
            activity.lifecycle.addObserver(destroyed)
            // A cancelled call, such as on a reload, drops its result when the screen closes.
            continuation.invokeOnCancellation {
                activity.runOnUiThread {
                    launcher.unregister()
                    activity.lifecycle.removeObserver(destroyed)
                }
            }
            try {
                launcher.launch(intent)
            } catch (_: ActivityNotFoundException) {
                finish(Result.failure(ContactsError.Failed("The device has no contacts app.")))
            }
        }
    }
}
