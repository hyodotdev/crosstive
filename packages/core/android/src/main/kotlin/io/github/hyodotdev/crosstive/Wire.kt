package io.github.hyodotdev.crosstive

/** A buffer did not hold what the generated reader expected. */
class WireException(reason: String) : RuntimeException("malformed wire data: $reason")

/**
 * Appends values to a byte buffer in the wire format.
 *
 * The format is documented in `crates/crosstive-runtime/src/wire.rs`.
 */
class WireWriter {
    private var data = ByteArray(64)
    private var size = 0

    fun toByteArray(): ByteArray = data.copyOf(size)

    /**
     * Makes room for `count` more bytes and returns where they start. It can
     * replace `data`, so callers take the result before they read `data`.
     */
    private fun grow(count: Int): Int {
        val start = size
        size += count
        if (size > data.size) data = data.copyOf(maxOf(size, data.size * 2))
        return start
    }

    private fun fixed(count: Int, value: Long) {
        val start = grow(count)
        for (index in 0 until count) data[start + index] = (value ushr (8 * index)).toByte()
    }

    fun bool(value: Boolean) = i8(if (value) 1 else 0)

    fun i8(value: Byte) {
        val start = grow(1)
        data[start] = value
    }

    fun i16(value: Short) = fixed(2, value.toLong())

    fun i32(value: Int) = fixed(4, value.toLong())

    fun i64(value: Long) = fixed(8, value)

    fun u8(value: UByte) = i8(value.toByte())

    fun u16(value: UShort) = i16(value.toShort())

    fun u32(value: UInt) = i32(value.toInt())

    fun u64(value: ULong) = i64(value.toLong())

    fun f32(value: Float) = i32(value.toRawBits())

    fun f64(value: Double) = i64(value.toRawBits())

    fun string(value: String) = bytes(value.encodeToByteArray())

    fun bytes(value: ByteArray) {
        i32(value.size)
        val start = grow(value.size)
        value.copyInto(data, start)
    }

    inline fun <T> option(value: T?, item: WireWriter.(T) -> Unit) {
        if (value == null) {
            u8(0u)
        } else {
            u8(1u)
            item(value)
        }
    }

    inline fun <T> list(values: List<T>, item: WireWriter.(T) -> Unit) {
        i32(values.size)
        for (value in values) item(value)
    }

    inline fun <T> map(values: Map<String, T>, item: WireWriter.(T) -> Unit) {
        i32(values.size)
        for ((key, value) in values) {
            string(key)
            item(value)
        }
    }
}

/** Reads values from a byte buffer in the order they were written. */
class WireReader(private val data: ByteArray) {
    private var position = 0

    /** Checks that `count` bytes remain, steps over them, and returns where they start. */
    private fun take(count: Int): Int {
        if (count < 0 || count > data.size - position) throw WireException("buffer ended early")
        val start = position
        position += count
        return start
    }

    private fun fixed(count: Int): Long {
        val start = take(count)
        var value = 0L
        for (index in 0 until count) {
            value = value or ((data[start + index].toLong() and 0xff) shl (8 * index))
        }
        return value
    }

    fun bool(): Boolean = when (u8().toInt()) {
        0 -> false
        1 -> true
        else -> throw WireException("bool is not 0 or 1")
    }

    fun i8(): Byte = data[take(1)]

    fun i16(): Short = fixed(2).toShort()

    fun i32(): Int = fixed(4).toInt()

    fun i64(): Long = fixed(8)

    fun u8(): UByte = i8().toUByte()

    fun u16(): UShort = i16().toUShort()

    fun u32(): UInt = i32().toUInt()

    fun u64(): ULong = i64().toULong()

    fun f32(): Float = Float.fromBits(i32())

    fun f64(): Double = Double.fromBits(i64())

    fun string(): String {
        val size = i32()
        val start = take(size)
        // The platform decoder, as the strict Kotlin one is several times slower.
        return String(data, start, size, Charsets.UTF_8)
    }

    fun bytes(): ByteArray {
        val size = i32()
        val start = take(size)
        return data.copyOfRange(start, start + size)
    }

    /** Reads a count and checks the buffer can hold that many items. */
    fun count(): Int {
        val count = i32()
        if (count < 0 || count > data.size - position) throw WireException("count exceeds the buffer")
        return count
    }

    inline fun <T> option(item: WireReader.() -> T): T? = when (u8().toInt()) {
        0 -> null
        1 -> item()
        else -> throw WireException("option tag is not 0 or 1")
    }

    inline fun <T> list(item: WireReader.() -> T): List<T> = List(count()) { item() }

    inline fun <T> map(item: WireReader.() -> T): Map<String, T> {
        val count = count()
        val values = LinkedHashMap<String, T>(count)
        repeat(count) {
            val key = string()
            values[key] = item()
        }
        return values
    }

    /** Fails when bytes remain: the two sides disagree about the type. */
    fun finish() {
        if (position != data.size) throw WireException("bytes left after the value")
    }
}

/** Wire-encodes one value. */
inline fun encode(write: WireWriter.() -> Unit): ByteArray = WireWriter().apply(write).toByteArray()

/** Reads a buffer that holds exactly one value. */
inline fun <T> decode(data: ByteArray, read: WireReader.() -> T): T {
    val reader = WireReader(data)
    return reader.read().also { reader.finish() }
}
