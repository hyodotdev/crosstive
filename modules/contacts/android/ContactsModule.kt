package io.github.hyodotdev.crosstive.contacts

import android.Manifest
import android.content.ContentUris
import android.content.OperationApplicationException
import android.content.pm.PackageManager
import android.database.ContentObserver
import android.net.Uri
import android.os.RemoteException
import android.provider.ContactsContract
import android.provider.ContactsContract.Contacts
import io.github.hyodotdev.crosstive.Crosstive
import io.github.hyodotdev.crosstive.PermissionAccess
import java.io.File
import java.io.IOException
import java.security.MessageDigest
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the Contacts module. */
class ContactsModule : ContactsSpec {
    private val context get() = Crosstive.applicationContext
    private val reader by lazy { ContactReader(context.contentResolver) }
    private val screens by lazy { ContactScreens(reader) }

    /** Whether the last look found the contacts readable; a listener waits for it. */
    private val readable = MutableStateFlow(false)

    override suspend fun pick(): Contact? = screens.pick(canRead = isGranted(READ))

    override suspend fun requestPermission(): ContactsPermission {
        if (access() != ContactsPermission.GRANTED) {
            if (!Crosstive.canAskPermissions) throw ContactsError.Busy()
            Crosstive.requestPermissions(READ, WRITE)
        }
        return access()
    }

    override suspend fun permission(): ContactsPermission = access()

    override suspend fun list(options: ContactQuery): List<Contact> = reading { reader.list(options) }

    override suspend fun find(id: String): Contact? = reading { reader.find(id) }

    override suspend fun image(id: String): String? = reading {
        val contact = contactUri(id)
        Contacts.openContactPhotoInputStream(context.contentResolver, contact, true)
            ?.use { it.readBytes() }
            ?.let { savePicture(it, id) }
    }

    override suspend fun add(contact: ContactDetails): String {
        val details = ContactText.checked(contact, adding = true)
        return writing { ContactWriter(context.contentResolver).add(details) }
    }

    override suspend fun update(id: String, contact: ContactDetails) {
        val details = ContactText.checked(contact, adding = false)
        writing { ContactWriter(context.contentResolver).update(contactUri(id), details) }
    }

    override suspend fun remove(id: String) = writing {
        if (context.contentResolver.delete(contactUri(id), null, null) == 0) throw ContactsError.NotFound()
    }

    override suspend fun showNew(contact: ContactDetails?): Boolean =
        screens.create(ContactText.checked(contact, adding = false))

    /** One save changes several rows, so what comes within [QUIET_MS] is one change. */
    override fun changed(): Flow<ContactsChange> = flow {
        access()
        readable.first { it }
        val changes = Channel<Unit>(Channel.CONFLATED)
        val observer = object : ContentObserver(null) {
            override fun onChange(selfChange: Boolean) {
                changes.trySend(Unit)
            }
        }
        context.contentResolver.registerContentObserver(ContactsContract.AUTHORITY_URI, true, observer)
        try {
            for (change in changes) {
                delay(QUIET_MS)
                changes.tryReceive()
                emit(ContactsChange(System.currentTimeMillis().toDouble()))
            }
        } finally {
            context.contentResolver.unregisterContentObserver(observer)
        }
    }

    private fun access(): ContactsPermission {
        readable.value = isGranted(READ)
        return when (Crosstive.permissionAccess(READ, WRITE)) {
            PermissionAccess.GRANTED -> ContactsPermission.GRANTED
            PermissionAccess.DENIED -> ContactsPermission.DENIED
            PermissionAccess.NOT_ASKED -> ContactsPermission.NOT_ASKED
        }
    }

    private fun isGranted(permission: String): Boolean =
        context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

    /** The contact with this ID, which exists. */
    private fun contactUri(id: String): Uri {
        val number = reader.contactId(id) ?: throw ContactsError.NotFound()
        return ContentUris.withAppendedId(Contacts.CONTENT_URI, number)
    }

    private suspend fun <T> reading(work: () -> T): T {
        access()
        if (!isGranted(READ)) throw ContactsError.PermissionDenied()
        return withContext(Dispatchers.IO) { reporting(work) }
    }

    /** A change reads the contact first, so it needs both permissions. */
    private suspend fun <T> writing(work: () -> T): T {
        if (access() != ContactsPermission.GRANTED) throw ContactsError.PermissionDenied()
        return withContext(Dispatchers.IO) { reporting(work) }
    }

    private fun <T> reporting(work: () -> T): T = try {
        work()
    } catch (error: ContactsError) {
        throw error
    } catch (_: SecurityException) {
        throw ContactsError.PermissionDenied()
    } catch (error: Exception) {
        when (error) {
            is RemoteException, is OperationApplicationException, is IOException, is RuntimeException ->
                throw ContactsError.Failed(error.message ?: error.toString())

            else -> throw error
        }
    }

    /** A changed picture gets another name, so no view shows the old one. */
    private fun savePicture(picture: ByteArray, id: String): String {
        val folder = File(context.cacheDir, "crosstive-contacts").apply { mkdirs() }
        val owner = digest(id.encodeToByteArray())
        val file = File(folder, "$owner-${digest(picture)}.jpg")
        if (!file.exists()) {
            folder.listFiles { _, name -> name.startsWith(owner) }?.forEach { it.delete() }
            // Written beside the file first, so no call returns half a picture.
            val partial = File.createTempFile("picture", null, context.cacheDir)
            try {
                partial.writeBytes(picture)
                if (!partial.renameTo(file)) throw IOException("The picture could not be written.")
            } finally {
                partial.delete()
            }
        }
        return Uri.fromFile(file).toString()
    }

    private fun digest(bytes: ByteArray): String =
        MessageDigest.getInstance("SHA-256").digest(bytes).take(8).joinToString("") { "%02x".format(it) }

    private companion object {
        const val READ = Manifest.permission.READ_CONTACTS
        const val WRITE = Manifest.permission.WRITE_CONTACTS
        const val QUIET_MS = 300L
    }
}
