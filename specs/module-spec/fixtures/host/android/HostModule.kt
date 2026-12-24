package io.github.hyodotdev.crosstive.host

import android.content.pm.PackageManager
import android.os.Build
import android.os.Looper
import io.github.hyodotdev.crosstive.Crosstive
import io.github.hyodotdev.crosstive.Json
import kotlin.experimental.xor
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow

/** Generator fixture: the Kotlin implementation of the Host module. */
class HostModule : HostSpec {
    private val notes = mutableListOf<UInt>()

    /** The app creates the module on the main thread; JavaScript calls from its own. */
    private val createdOnMainThread = Looper.myLooper() == Looper.getMainLooper()

    override fun ping() = Unit

    override fun add(a: Double, b: Double) = a + b

    override fun echoBool(value: Boolean) = value

    override fun echoI8(value: Byte) = value

    override fun echoI16(value: Short) = value

    override fun echoI32(value: Int) = value

    override fun echoI64(value: Long) = value

    override fun echoU8(value: UByte) = value

    override fun echoU16(value: UShort) = value

    override fun echoU32(value: UInt) = value

    override fun echoU64(value: ULong) = value

    override fun echoF32(value: Float) = value

    override fun echoString(value: String) = value

    override fun xorBytes(value: ByteArray, key: UByte) = ByteArray(value.size) { value[it] xor key.toByte() }

    override fun echoOption(value: String?) = value

    override fun echoList(value: List<Int>) = value

    override fun echoMap(value: Map<String, Double>) = value

    override fun echoProfile(value: Profile) = value

    override fun echoShape(value: Shape) = value

    override fun echoColor(value: Color) = value

    override fun echoJson(value: Json) = value

    override fun echoOptionalJson(value: Json?) = value

    override fun echoDocument(value: Document) = value

    override fun sampleJson() = Json.from(mapOf("nan" to Double.NaN, "list" to listOf(1, "two", null)))

    override fun fail(code: Int): Int = when (code) {
        1 -> throw HostError.NotReady()
        2 -> throw HostError.Rejected(reason = "the fixture rejects code 2", requested = code)
        else -> code
    }

    override suspend fun delayedAdd(a: Double, b: Double, delayMs: UInt): Double {
        delay(delayMs.toLong())
        return a + b
    }

    override suspend fun delayedProfile(value: Profile) = value

    override suspend fun failLater(code: Int) = fail(code)

    override suspend fun note(value: UInt) {
        synchronized(notes) { notes += value }
        delay(1)
    }

    override fun takeNotes(): List<UInt> = synchronized(notes) { notes.toList().also { notes.clear() } }

    override fun tick(): Flow<Tick> = flow {
        var count = 0u
        while (true) {
            count += 1u
            val detail = Json.from(mapOf("count" to count.toInt(), "odd" to (count % 2u == 1u)))
            emit(Tick(count = count, label = count.toString(), detail = detail))
            delay(TICK_INTERVAL_MS)
        }
    }

    override fun sdkIntAndroid() = Build.VERSION.SDK_INT.toUInt()

    override suspend fun sdkIntLaterAndroid() = Build.VERSION.SDK_INT.toUInt()

    override fun crashAndroid(): Unit = throw IllegalStateException("the fixture crashes on request")

    override fun startedAtLaunch() = createdOnMainThread

    override fun buildIdAndroid(): String = Crosstive.applicationContext.run {
        getString(resources.getIdentifier("crosstive_fixture_host_build_id", "string", packageName))
    }

    override fun hasCamera() =
        Crosstive.applicationContext.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)

    private companion object {
        /** How often `tick` emits. */
        const val TICK_INTERVAL_MS = 20L
    }
}
