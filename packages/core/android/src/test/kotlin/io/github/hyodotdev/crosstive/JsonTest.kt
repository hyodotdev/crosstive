package io.github.hyodotdev.crosstive

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Test

/** The same cases as the Swift runtime's `JsonTests`, so both sides agree on the bytes. */
class JsonTest {
    private fun bytesOf(vararg values: Int) = ByteArray(values.size) { values[it].toByte() }

    private fun roundTrip(value: Json): Json = decode(encode { json(value) }) { json() }

    /** `depth` arrays, one inside the other, around a null. */
    private fun nested(depth: Int): ByteArray {
        val bytes = ByteArray(depth * 5 + 1)
        for (level in 0 until depth) {
            bytes[level * 5] = 5
            bytes[level * 5 + 1] = 1
        }
        return bytes
    }

    @Test
    fun everyShapeRoundTrips() {
        val value = Json.from(
            mapOf(
                "null" to null,
                "yes" to true,
                "no" to false,
                "한글 🙂" to "값",
                "" to 1e300,
                "int" to 7,
                "list" to listOf(emptyList<Any?>(), emptyMap<String, Any?>(), listOf(1.5, "a"))
            )
        )
        assertEquals(value, roundTrip(value))
    }

    @Test
    fun layoutIsATagThenTheValue() {
        val value = Json.Array(listOf(Json.Null, Json.Bool(true), Json.String("a")))
        assertArrayEquals(bytesOf(5, 3, 0, 0, 0, 0, 2, 4, 1, 0, 0, 0, 0x61), encode { json(value) })
        assertArrayEquals(bytesOf(3, 0, 0, 0, 0, 0, 0, 0, 0x80), encode { json(Json.Number(-0.0)) })
        assertEquals(Json.Number(-0.0), roundTrip(Json.Number(-0.0)))
    }

    @Test
    fun malformedInputFails() {
        assertThrows(WireException::class.java) { decode(bytesOf(7)) { json() } }
        assertThrows(WireException::class.java) { decode(bytesOf(3, 0)) { json() } }
        decode(nested(Json.MAX_DEPTH)) { json() }
        val error = assertThrows(WireException::class.java) { decode(nested(Json.MAX_DEPTH + 1)) { json() } }
        assertEquals("malformed wire data: JSON is nested too deep", error.message)
        // A hostile depth fails before it can exhaust the stack.
        assertThrows(WireException::class.java) { decode(nested(1_000_000)) { json() } }
    }

    @Test
    fun plainKotlinValuesConvertBothWays() {
        val plain = mapOf(
            "flag" to true,
            "count" to 2,
            "big" to 3L,
            "ratio" to 0.5f,
            "name" to "a",
            "none" to null,
            "list" to listOf(1, arrayOf("b"))
        )
        val expected = Json.Object(
            mapOf(
                "flag" to Json.Bool(true),
                "count" to Json.Number(2.0),
                "big" to Json.Number(3.0),
                "ratio" to Json.Number(0.5),
                "name" to Json.String("a"),
                "none" to Json.Null,
                "list" to Json.Array(listOf(Json.Number(1.0), Json.Array(listOf(Json.String("b")))))
            )
        )
        assertEquals(expected, Json.from(plain))
        assertEquals(
            mapOf(
                "flag" to true,
                "count" to 2.0,
                "big" to 3.0,
                "ratio" to 0.5,
                "name" to "a",
                "none" to null,
                "list" to listOf(1.0, listOf("b"))
            ),
            expected.toAny()
        )
        assertThrows(IllegalArgumentException::class.java) { Json.from(mapOf(1 to "a")) }
        assertThrows(IllegalArgumentException::class.java) { Json.from(Any()) }
    }
}
