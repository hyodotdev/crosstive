package io.github.hyodotdev.crosstive.sqlite

/**
 * One statement of a SQL text. The driver does not tell where a statement
 * ends or how many parameters it takes, so [scripts] reads both.
 */
internal class Script(
    val sql: String,
    val parameters: Int,
    /** Whether it starts or ends a transaction. */
    val controlsTransaction: Boolean
)

/** Splits [sql] at the semicolons that end a statement. Empty statements are left out. */
internal fun scripts(sql: String): List<Script> {
    val statements = mutableListOf<Script>()
    var position = 0
    while (position < sql.length) {
        val reader = StatementReader(sql, position)
        reader.read()?.let { statements += it }
        position = reader.position
    }
    return statements
}

/** Reads one statement of [sql] from [start]. [position] is then where the next one starts. */
private class StatementReader(private val sql: String, private val start: Int) {
    var position = start
        private set

    /** The words the statement starts with, in capitals: enough to tell what it is. */
    private val words = mutableListOf<String>()
    private val named = mutableSetOf<String>()
    private var parameters = 0
    private var isEmpty = true

    /** The last two tokens, with any but `;` and a word as an empty text. */
    private var last = ""
    private var beforeLast = ""

    fun read(): Script? {
        while (position < sql.length) {
            val from = position
            val token = next()
            if (token == null) continue
            if (token == ";" && (!isTrigger || endsBody)) return script(from)
            isEmpty = false
            if (words.size < KEPT_WORDS) words += token
            beforeLast = last
            last = token
        }
        return script(sql.length)
    }

    private fun script(end: Int): Script? {
        if (isEmpty) return null
        // `ROLLBACK TO` only goes back to a savepoint.
        val controlsTransaction = words[0] in CONTROL && "TO" !in words.take(3)
        return Script(sql.substring(start, end), parameters, controlsTransaction)
    }

    /** The body of a trigger holds statements, and ends with `; END;`. */
    private val isTrigger: Boolean
        get() {
            val create = words.indexOf("CREATE")
            val explains = words.take(create.coerceAtLeast(0)).all { it in EXPLAIN }
            if (create < 0 || !explains) return false
            val kind = words.drop(create + 1).firstOrNull { it !in TEMPORARY }
            return kind == "TRIGGER"
        }

    private val endsBody get() = last == "END" && beforeLast == ";"

    /** Moves past one token. `null` for spaces and comments. */
    private fun next(): String? {
        val first = sql[position]
        when {
            first <= ' ' -> position++
            sql.startsWith("--", position) -> position = after("\n", position + 2)
            sql.startsWith("/*", position) -> position = after("*/", position + 2)
            else -> return token(first)
        }
        return null
    }

    private fun token(first: Char): String {
        when {
            first == ';' -> {
                position++
                return ";"
            }

            first == '\'' || first == '"' || first == '`' -> skipQuoted(first)

            first == '[' -> position = after("]", position + 1)

            first == '?' -> {
                val digits = take(position + 1) { it in '0'..'9' }
                parameters = maxOf(parameters, digits.toIntOrNull() ?: (parameters + 1))
            }

            first in ":@$" -> {
                val name = take(position + 1, ::isWordPart)
                if (name.isNotEmpty() && named.add(first + name)) parameters++
            }

            isWordPart(first) -> return take(position, ::isWordPart).uppercase()

            else -> position++
        }
        return ""
    }

    /** Takes the characters from [from] that [accepts] allows, and moves past them. */
    private fun take(from: Int, accepts: (Char) -> Boolean): String {
        var end = from
        while (end < sql.length && accepts(sql[end])) end++
        position = end
        return sql.substring(from, end)
    }

    /** Moves past a quoted text, in which a doubled quote stands for one. */
    private fun skipQuoted(quote: Char) {
        do {
            position = after(quote.toString(), position + 1)
        } while (position < sql.length && sql[position] == quote)
    }

    /** Where the text after [end] starts, or the end of the SQL. */
    private fun after(end: String, from: Int): Int {
        val index = sql.indexOf(end, from)
        return if (index < 0) sql.length else index + end.length
    }

    private companion object {
        /** `EXPLAIN QUERY PLAN CREATE TEMP TRIGGER`. */
        const val KEPT_WORDS = 6
        val CONTROL = setOf("BEGIN", "COMMIT", "END", "ROLLBACK")
        val EXPLAIN = setOf("EXPLAIN", "QUERY", "PLAN")
        val TEMPORARY = setOf("TEMP", "TEMPORARY")

        fun isWordPart(char: Char) = char.isLetterOrDigit() || char == '_' || char == '$' || char.code > 0x7f
    }
}
