package io.github.hyodotdev.crosstive.sqlite

import android.net.Uri
import io.github.hyodotdev.crosstive.Crosstive
import io.github.hyodotdev.crosstive.Json
import java.io.File
import java.io.IOException
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** The Kotlin implementation of the Sqlite module. */
class SqliteModule : SqliteSpec {
    private val directory = File(Crosstive.applicationContext.filesDir, "crosstive/sqlite")
    private val opened = ConcurrentHashMap<String, Database>()

    override suspend fun run(database: String, sql: String, parameters: List<Json>?): RunResult =
        named(database).use { it.run(sql, parameters.orEmpty()) }

    override suspend fun query(
        database: String,
        sql: String,
        parameters: List<Json>?
    ): List<Map<String, Json>> = named(database).use { it.query(sql, parameters.orEmpty()) }

    override suspend fun transaction(database: String, statements: List<Statement>): List<RunResult> =
        named(database).use { it.transaction(statements) }

    override suspend fun migrate(database: String, steps: List<String>): UInt =
        named(database).use { it.migrate(steps) }

    override suspend fun close(database: String) = named(database).close()

    override suspend fun remove(database: String) = named(database).remove()

    override suspend fun importFile(database: String, from: String, options: ImportOptions) =
        named(database).importFile(file(from), replaces = options.replace == true)

    override suspend fun exportFile(database: String, to: String) = named(database).exportFile(file(to))

    private fun file(uri: String): File {
        val path = Uri.parse(uri).takeIf { it.scheme == "file" }?.path
        return File(path ?: throw SqliteError.InvalidInput("$uri is not a file:// URI."))
    }

    override suspend fun databases(): List<String> = withContext(Dispatchers.IO) {
        directory.list().orEmpty()
            .filter { it.endsWith(Database.SUFFIX) }
            .map { it.removeSuffix(Database.SUFFIX) }
            .sorted()
    }

    // What the JavaScript that is gone left open, such as a transaction, ends here.
    override fun javaScriptStopped() {
        for (database in opened.values) {
            // Undispatched: it takes its turn before a call of the next JavaScript.
            Crosstive.scope.launch(start = CoroutineStart.UNDISPATCHED) { database.close() }
        }
    }

    private fun named(name: String): Database {
        val isAllowed = name.all { it in 'a'..'z' || it in 'A'..'Z' || it in '0'..'9' || it in "-_." }
        if (!isAllowed || name.isEmpty() || name.startsWith('.')) {
            throw SqliteError.InvalidInput("`$name` cannot name a database.")
        }
        return opened.getOrPut(name) { Database(File(directory, name + Database.SUFFIX)) }
    }
}

/** A database file and the queue that runs its calls one at a time. */
private class Database(private val file: File) {
    private val queue = Dispatchers.IO.limitedParallelism(1)

    /** Open from the first call to `close`. Used on [queue] only. */
    private var connection: Connection? = null

    suspend fun <T> use(work: (Connection) -> T): T = withContext(queue) {
        work(connection ?: Connection(file).also { connection = it })
    }

    suspend fun close() = withContext(queue) { closeNow() }

    suspend fun remove() = withContext(queue) {
        closeNow()
        deleteFiles(listOf("") + COMPANIONS)
    }

    private fun deleteFiles(endings: List<String>) {
        for (ending in endings) {
            val part = file.with(ending)
            if (!part.delete() && part.exists()) {
                throw SqliteError.Failed("Android did not delete ${part.name}.")
            }
        }
    }

    /** Works on a copy, so only a file that SQLite can read becomes a database. */
    suspend fun importFile(source: File, replaces: Boolean) = withContext(queue) {
        if (!replaces && file.exists()) throw SqliteError.Exists()
        if (!source.isFile) throw SqliteError.Unreadable("There is no file $source.")
        // SQLite would take an empty file for a new database.
        if (source.length() == 0L) throw SqliteError.Unreadable("The file is empty.")
        val directory = File(Crosstive.applicationContext.cacheDir, "crosstive-sqlite-${UUID.randomUUID()}")
        val copy = File(directory, "copy")
        try {
            copy(source, copy)
            file.parentFile?.mkdirs()
            // Closing moved the log of the database into it. SQLite would read it into the new one.
            closeNow()
            deleteFiles(COMPANIONS)
            if (!copy.renameTo(file)) throw SqliteError.Failed("Android did not move the copy of $source.")
        } finally {
            directory.deleteRecursively()
        }
    }

    /** Copies a database with what its `-wal` or `-journal` holds. */
    private fun copy(source: File, copy: File) = try {
        for (ending in listOf("", "-journal", "-wal")) {
            val part = source.with(ending)
            if (part.exists()) part.copyTo(copy.with(ending))
        }
        val connection = Connection(copy)
        try {
            connection.query("SELECT count(*) FROM sqlite_schema", emptyList())
            // Puts everything in the one file.
            connection.query("PRAGMA journal_mode = DELETE", emptyList())
        } finally {
            connection.close()
        }
    } catch (error: IOException) {
        throw SqliteError.Unreadable(error.message ?: "Android did not read $source.")
    } catch (error: SqliteError.Failed) {
        throw SqliteError.Unreadable(error.message)
    }

    suspend fun exportFile(target: File) = use { connection ->
        val directory = target.parentFile
        if (directory?.isDirectory !=
            true
        ) {
            throw SqliteError.InvalidInput("There is no directory $directory.")
        }
        if (target.isDirectory) throw SqliteError.InvalidInput("$target is a directory.")
        // Next to the target, so a rename replaces it once it is complete.
        val part = File(directory, ".${UUID.randomUUID()}")
        try {
            connection.run("VACUUM INTO ?", listOf(Json.String(part.path)))
            // SQLite would read the log of the file that was there into the new one.
            for (ending in COMPANIONS) target.with(ending).delete()
            if (!part.renameTo(target)) throw SqliteError.Failed("Android did not replace $target.")
        } finally {
            part.delete()
        }
    }

    private fun closeNow() {
        connection?.close()
        connection = null
    }

    companion object {
        /** Keeps `notes-wal`, a database, apart from the log SQLite writes for `notes`. */
        const val SUFFIX = ".sqlite"

        /** What SQLite writes next to a database, after its name. */
        val COMPANIONS = listOf("-journal", "-wal", "-shm")

        fun File.with(ending: String) = File(path + ending)
    }
}
