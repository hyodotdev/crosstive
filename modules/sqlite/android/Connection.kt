package io.github.hyodotdev.crosstive.sqlite

import androidx.sqlite.SQLITE_DATA_BLOB
import androidx.sqlite.SQLITE_DATA_FLOAT
import androidx.sqlite.SQLITE_DATA_INTEGER
import androidx.sqlite.SQLITE_DATA_TEXT
import androidx.sqlite.SQLiteConnection
import androidx.sqlite.SQLiteException
import androidx.sqlite.SQLiteStatement
import androidx.sqlite.driver.bundled.BundledSQLiteDriver
import androidx.sqlite.execSQL
import io.github.hyodotdev.crosstive.Json
import java.io.File
import kotlin.io.encoding.Base64

/** One open database. Its owner uses it from one queue. */
internal class Connection(file: File) {
    private val sqlite: SQLiteConnection

    /** Reads what the last statement did. */
    private val counts: SQLiteStatement

    init {
        file.parentFile?.mkdirs()
        sqlite = reporting { BundledSQLiteDriver().open(file.path) }
        try {
            execute("PRAGMA busy_timeout = 5000")
            execute("PRAGMA journal_mode = WAL")
            execute("PRAGMA foreign_keys = ON")
            counts = reporting { sqlite.prepare("SELECT total_changes(), changes(), last_insert_rowid()") }
        } catch (error: SqliteError) {
            sqlite.close()
            throw error
        }
    }

    /** Rolls back a transaction that is still open. */
    fun close() {
        counts.close()
        sqlite.close()
    }

    fun run(sql: String, parameters: List<Json>): RunResult = run(single(sql), parameters)

    private fun run(statement: Script, parameters: List<Json>): RunResult {
        val before = counts().total
        prepare(statement, parameters) { while (it.step()) Unit }
        val after = counts()
        // A statement that changes no rows leaves the count of the one before it.
        val changes = if (after.total == before) 0u else after.changes.toUInt()
        return RunResult(changes, after.lastInsertId.toDouble())
    }

    fun query(sql: String, parameters: List<Json>): List<Map<String, Json>> =
        prepare(single(sql), parameters) { statement ->
            val rows = mutableListOf<Map<String, Json>>()
            var names = emptyList<String>()
            while (statement.step()) {
                // Read after the first step, which may prepare the statement again.
                if (rows.isEmpty()) names = statement.getColumnNames()
                rows += names.withIndex().associate { (index, name) -> name to statement.value(index) }
            }
            rows
        }

    fun transaction(statements: List<Statement>): List<RunResult> = atomically {
        statements.map { statement ->
            run(inTransaction(single(statement.sql)), statement.parameters.orEmpty())
        }
    }

    fun migrate(steps: List<String>): UInt {
        val done = query("PRAGMA user_version", emptyList()).single().values.single().let {
            (it as Json.Number).value.toInt()
        }
        if (done < 0) throw SqliteError.Failed("`user_version` is $done, not a count of steps.")
        if (done > steps.size) throw SqliteError.NewerDatabase()
        if (done == steps.size) return 0u
        atomically {
            for ((index, step) in steps.withIndex().drop(done)) {
                try {
                    for (statement in scripts(step)) {
                        prepare(inTransaction(statement), null) { while (it.step()) Unit }
                    }
                } catch (error: SqliteError.Constraint) {
                    throw SqliteError.Constraint("Step ${index + 1}: ${error.message}")
                } catch (error: SqliteError.Failed) {
                    throw SqliteError.Failed("Step ${index + 1}: ${error.message}")
                } catch (error: SqliteError.InvalidInput) {
                    throw SqliteError.InvalidInput("Step ${index + 1}: ${error.message}")
                }
            }
            execute("PRAGMA user_version = ${steps.size}")
        }
        return (steps.size - done).toUInt()
    }

    private class Counts(val total: Long, val changes: Long, val lastInsertId: Long)

    private fun counts(): Counts = reporting {
        counts.step()
        Counts(counts.getLong(0), counts.getLong(1), counts.getLong(2)).also { counts.reset() }
    }

    /** Runs [work] in one transaction, which a throw rolls back. */
    private fun <T> atomically(work: () -> T): T {
        execute("BEGIN IMMEDIATE")
        try {
            return work().also { execute("COMMIT") }
        } catch (error: Throwable) {
            // Some errors, such as a full disk, have rolled it back already.
            runCatching { if (sqlite.inTransaction()) execute("ROLLBACK") }
            throw error
        }
    }

    /** Refuses a statement that would end the transaction half way. */
    private fun inTransaction(statement: Script): Script {
        if (statement.controlsTransaction) {
            throw SqliteError.InvalidInput("A transaction holds no BEGIN, COMMIT, END, or ROLLBACK.")
        }
        return statement
    }

    private fun single(sql: String): Script {
        val statements = scripts(sql)
        return when (statements.size) {
            0 -> throw SqliteError.InvalidInput("The SQL holds no statement.")
            1 -> statements[0]
            else -> throw SqliteError.InvalidInput("The SQL holds more than one statement.")
        }
    }

    private fun execute(sql: String) = reporting { sqlite.execSQL(sql) }

    /** Prepares a statement for [work]. Without [parameters] each `?` is NULL. */
    private fun <T> prepare(script: Script, parameters: List<Json>?, work: (SQLiteStatement) -> T): T =
        reporting {
            sqlite.prepare(script.sql).use { statement ->
                if (parameters != null) {
                    if (parameters.size != script.parameters) {
                        throw SqliteError.InvalidInput(
                            "${parameters.size} given, and the SQL takes ${script.parameters}."
                        )
                    }
                    parameters.forEachIndexed { index, value -> statement.bind(index + 1, value) }
                }
                work(statement)
            }
        }
}

private fun SQLiteStatement.bind(index: Int, value: Json) {
    when (value) {
        Json.Null -> bindNull(index)

        is Json.Bool -> bindLong(index, if (value.value) 1 else 0)

        is Json.Number -> {
            val number = value.value
            // The upper bound is 2^63, one more than the largest integer.
            val isInteger = number % 1.0 == 0.0 && number >= -TWO_TO_63 && number < TWO_TO_63
            if (isInteger) bindLong(index, number.toLong()) else bindDouble(index, number)
        }

        is Json.String -> bindText(index, value.value)

        is Json.Object -> {
            val text = (value.entries["base64"] as? Json.String)?.value
                ?: throw SqliteError.InvalidInput("Parameter $index is an object without `base64`.")
            val bytes = try {
                Base64.decode(text)
            } catch (_: IllegalArgumentException) {
                throw SqliteError.InvalidInput("Parameter $index is not valid base64.")
            }
            bindBlob(index, bytes)
        }

        is Json.Array -> throw SqliteError.InvalidInput("Parameter $index is a list.")
    }
}

private fun SQLiteStatement.value(column: Int): Json = when (getColumnType(column)) {
    SQLITE_DATA_INTEGER -> {
        val value = getLong(column)
        val isSafe = value in -SAFE_INTEGER..SAFE_INTEGER
        if (isSafe) Json.Number(value.toDouble()) else Json.String(value.toString())
    }

    SQLITE_DATA_FLOAT -> {
        val value = getDouble(column)
        if (value.isFinite()) Json.Number(value) else Json.Null
    }

    SQLITE_DATA_TEXT -> Json.String(getText(column))

    SQLITE_DATA_BLOB -> Json.Object(mapOf("base64" to Json.String(Base64.encode(getBlob(column)))))

    else -> Json.Null
}

/** Runs [work] and turns SQLite's exception into the module's error. */
private inline fun <T> reporting(work: () -> T): T = try {
    work()
} catch (error: SQLiteException) {
    // The driver writes "Error code: 19, message: UNIQUE constraint failed: t.a".
    val parts = REPORT.matchEntire(error.message.orEmpty())?.destructured
    val (code, message) = parts ?: throw SqliteError.Failed(error.message ?: "SQLite gave no reason.")
    // The low byte is the kind; the rest says which constraint.
    val isConstraint = code.toInt() and 0xff == CONSTRAINT
    throw if (isConstraint) SqliteError.Constraint(message) else SqliteError.Failed(message)
}

private val REPORT = Regex("Error code: (\\d+), message: (.*)", RegexOption.DOT_MATCHES_ALL)

/** SQLite's result code for a broken constraint. */
private const val CONSTRAINT = 19

/** The largest integer up to which JavaScript numbers hold every one. */
private const val SAFE_INTEGER = 9_007_199_254_740_991L

private const val TWO_TO_63 = 9.223372036854775808E18
