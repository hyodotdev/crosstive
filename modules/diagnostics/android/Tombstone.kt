package io.github.hyodotdev.crosstive.diagnostics

/**
 * What Android writes about a crash in native code: a protocol buffer, described in
 * `system/core/debuggerd/proto/tombstone.proto` of Android. Only the reason and the thread that
 * crashed are read.
 */
internal class Tombstone private constructor(val message: String, val stack: String) {
    companion object {
        /** `null` when the data is not what the description says. */
        fun read(bytes: ByteArray): Tombstone? = runCatching {
            val crash = Message(bytes)
            val signal = crash.message(10)
            val thread = crash.messages(16)
                .firstOrNull { it.number(1) == crash.number(6) }
                ?.message(2)
            val reasons = listOfNotNull(
                signal?.let { listOfNotNull(it.text(2), it.text(4)).joinToString(" ") },
                crash.text(14),
                crash.messages(15).firstNotNullOfOrNull { it.text(1) }
            )
            val frames = thread?.messages(4).orEmpty().mapIndexed { index, frame ->
                val function = frame.text(4)?.let { " ($it+${frame.number(5)})" }.orEmpty()
                val build = frame.text(8)?.let { " (BuildId: $it)" }.orEmpty()
                "#%02d pc %016x %s%s%s".format(index, frame.number(1), frame.text(6), function, build)
            }
            Tombstone(
                reasons.joinToString(": "),
                (listOf("Thread ${thread?.text(2)}") + frames).joinToString("\n")
            )
        }.getOrNull()
    }

    /** The fields of one message, by number. */
    private class Message(private val bytes: ByteArray) {
        private var at = 0
        private val fields = mutableMapOf<Int, MutableList<Any>>()

        init {
            while (at < bytes.size) {
                val tag = varint().toInt()
                val value: Any = when (tag and 7) {
                    0 -> varint()
                    1 -> take(8)
                    2 -> take(varint().toInt())
                    5 -> take(4)
                    else -> error("Unknown wire type")
                }
                fields.getOrPut(tag ushr 3) { mutableListOf() } += value
            }
        }

        fun number(field: Int): Long = fields[field]?.lastOrNull() as? Long ?: 0

        fun text(field: Int): String? = data(field).lastOrNull()?.decodeToString()?.ifEmpty { null }

        fun message(field: Int): Message? = data(field).lastOrNull()?.let(::Message)

        fun messages(field: Int): List<Message> = data(field).map(::Message)

        private fun data(field: Int) = fields[field].orEmpty().filterIsInstance<ByteArray>()

        private fun take(count: Int): ByteArray {
            at += count
            return bytes.copyOfRange(at - count, at)
        }

        private fun varint(): Long {
            var value = 0L
            var shift = 0
            while (true) {
                val byte = bytes[at++].toLong()
                value = value or ((byte and 0x7f) shl shift)
                if (byte >= 0) return value
                shift += 7
            }
        }
    }
}
