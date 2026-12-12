package io.github.hyodotdev.crosstive

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

/** The same cases as the Swift runtime's `WireTests`, so both sides agree on the bytes. */
class WireTest {
    private fun bytesOf(vararg values: Int) = ByteArray(values.size) { values[it].toByte() }

    /** Writes a value, checks the bytes when given, and reads it back. */
    private fun <T> roundTrip(
        value: T,
        write: WireWriter.(T) -> Unit,
        read: WireReader.() -> T,
        bytes: ByteArray? = null
    ) {
        val data = encode { write(value) }
        if (bytes != null) assertArrayEquals(bytes, data)
        assertEquals(value, decode(data, read))
    }

    private fun assertFails(bytes: ByteArray, reason: String, read: WireReader.() -> Any?) {
        val error = assertThrows(WireException::class.java) { decode(bytes, read) }
        assertEquals("malformed wire data: $reason", error.message)
    }

    @Test
    fun numbersAreLittleEndian() {
        roundTrip(true, { bool(it) }, { bool() }, bytesOf(1))
        roundTrip(Byte.MIN_VALUE, { i8(it) }, { i8() }, bytesOf(0x80))
        roundTrip(0x1234.toUShort(), { u16(it) }, { u16() }, bytesOf(0x34, 0x12))
        roundTrip(-2, { i32(it) }, { i32() }, bytesOf(0xFE, 0xFF, 0xFF, 0xFF))
        roundTrip(ULong.MAX_VALUE, { u64(it) }, { u64() }, ByteArray(8) { 0xFF.toByte() })
        roundTrip(1.5f, { f32(it) }, { f32() }, bytesOf(0, 0, 0xC0, 0x3F))
        val negativeZero = encode { f64(-0.0) }
        assertArrayEquals(bytesOf(0, 0, 0, 0, 0, 0, 0, 0x80), negativeZero)
        assertEquals((-0.0).toRawBits(), decode(negativeZero) { f64() }.toRawBits())
    }

    @Test
    fun stringsAndBytesCarryAByteLength() {
        roundTrip("", { string(it) }, { string() }, bytesOf(0, 0, 0, 0))
        roundTrip("né", { string(it) }, { string() }, bytesOf(3, 0, 0, 0, 0x6E, 0xC3, 0xA9))
        roundTrip("한글 🙂", { string(it) }, { string() })
        val data = encode { bytes(bytesOf(0, 255, 7)) }
        assertArrayEquals(bytesOf(3, 0, 0, 0, 0, 255, 7), data)
        assertArrayEquals(bytesOf(0, 255, 7), decode(data) { bytes() })
    }

    @Test
    fun optionsListsAndMaps() {
        roundTrip<String?>(null, { option(it) { string(it) } }, { option { string() } }, bytesOf(0))
        roundTrip<String?>(
            "a",
            { option(it) { string(it) } },
            { option { string() } },
            bytesOf(1, 1, 0, 0, 0, 0x61)
        )
        roundTrip(emptyList<Int>(), { list(it) { i32(it) } }, { list { i32() } }, bytesOf(0, 0, 0, 0))
        roundTrip(
            listOf<UByte>(1u, 2u),
            { list(it) { u8(it) } },
            { list { u8() } },
            bytesOf(2, 0, 0, 0, 1, 2)
        )
        roundTrip(
            listOf(listOf("a", null), emptyList()),
            { list(it) { list(it) { option(it) { string(it) } } } },
            { list { list { option { string() } } } }
        )
        roundTrip(mapOf("a" to 1L, "b" to 2L), { map(it) { i64(it) } }, { map { i64() } })
        roundTrip(
            mapOf("k" to listOf(1.5)),
            { map(it) { list(it) { f64(it) } } },
            { map { list { f64() } } },
            bytesOf(1, 0, 0, 0, 1, 0, 0, 0, 0x6B, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xF8, 0x3F)
        )
    }

    @Test
    fun aWriterGrowsPastItsFirstBuffer() {
        val long = "x".repeat(1000)
        roundTrip(listOf(long, long), { list(it) { string(it) } }, { list { string() } })
    }

    @Test
    fun damagedBuffersFailInsteadOfReadingOutOfBounds() {
        assertFails(bytesOf(1, 2), "buffer ended early") { i32() }
        assertFails(bytesOf(5, 0, 0, 0, 0x61), "buffer ended early") { string() }
        assertFails(bytesOf(0xFF, 0xFF, 0xFF, 0xFF), "buffer ended early") { string() }
        assertFails(bytesOf(0xFF, 0xFF, 0xFF, 0xFF), "count exceeds the buffer") { list { u64() } }
        assertFails(bytesOf(2, 0, 0, 0, 1, 0), "buffer ended early") { list { u64() } }
        assertFails(bytesOf(2), "bool is not 0 or 1") { bool() }
        assertFails(bytesOf(2), "option tag is not 0 or 1") { option { i32() } }
        assertFails(bytesOf(1, 2), "bytes left after the value") { u8() }
    }
}
