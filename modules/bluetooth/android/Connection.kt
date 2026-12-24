package io.github.hyodotdev.crosstive.bluetooth

import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattConnectionSettings
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothProfile
import android.bluetooth.BluetoothStatusCodes
import android.content.Context
import android.os.Build
import io.github.hyodotdev.crosstive.Broadcast
import io.github.hyodotdev.crosstive.Crosstive
import java.util.UUID
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull

/**
 * A device that is connected or about to be. [ended] gets the reason when it ends by itself, and
 * nothing when the app ended it. Its caller has the permission.
 */
@SuppressLint("MissingPermission")
internal class Connection(
    private val device: String,
    private val changes: Broadcast<ValueChange>,
    private val ended: (Connection, String?) -> Unit
) : BluetoothGattCallback() {
    private var gatt: BluetoothGatt? = null
    private var begin: () -> BluetoothGatt? = { null }
    private val opened = CompletableDeferred<Unit>()

    /** Android takes one request at a time. */
    private val turn = Mutex()

    @Volatile
    private var request: Request? = null

    @Volatile
    private var isClosed = false

    @Volatile
    var maxWriteLength = 20u
        private set

    val isReady get() = opened.isCompleted && !isClosed

    private class Request(val value: UUID?) {
        val answer = CompletableDeferred<ByteArray>()
    }

    suspend fun open(context: Context, adapter: BluetoothAdapter, timeout: Double): List<Service> {
        synchronized(this) {
            if (gatt == null) {
                begin = { connect(context, adapter.getRemoteDevice(device)) }
                gatt = begin()
            }
        }
        withTimeoutOrNull((timeout * 1000).toLong()) { opened.await() } ?: run {
            close(BluetoothError.TimedOut())
            throw BluetoothError.TimedOut()
        }
        return gatt?.services.orEmpty().map { it.toService() }
    }

    // Opening: connect, agree on longer writes, and look what the device offers.

    private fun connect(context: Context, remote: BluetoothDevice): BluetoothGatt? {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.CINNAMON_BUN) {
            val settings = BluetoothGattConnectionSettings.Builder()
                .setTransport(BluetoothDevice.TRANSPORT_LE)
                .build()
            return remote.connectGatt(settings, context.mainExecutor, this)
        }
        @Suppress("DEPRECATION")
        return remote.connectGatt(context, false, this, BluetoothDevice.TRANSPORT_LE)
    }

    /** Android gives up early, and fails at times for no reason. iOS goes on until the app ends it. */
    private fun tryAgain() {
        Crosstive.scope.launch {
            delay(RETRY_MILLIS)
            synchronized(this@Connection) {
                if (isClosed) return@launch
                gatt?.close()
                gatt = begin()
            }
        }
    }

    override fun onConnectionStateChange(gatt: BluetoothGatt, status: Int, newState: Int) {
        if (newState == BluetoothProfile.STATE_CONNECTED) {
            if (!gatt.requestMtu(LONGEST_MTU)) gatt.discoverServices()
        } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
            if (isReady) lose("The connection ended with status $status.") else tryAgain()
        }
    }

    override fun onMtuChanged(gatt: BluetoothGatt, mtu: Int, status: Int) {
        if (status == BluetoothGatt.GATT_SUCCESS) maxWriteLength = (mtu - 3).coerceAtMost(512).toUInt()
        if (!opened.isCompleted) gatt.discoverServices()
    }

    override fun onServicesDiscovered(gatt: BluetoothGatt, status: Int) {
        if (status == BluetoothGatt.GATT_SUCCESS) {
            opened.complete(Unit)
        } else {
            close(BluetoothError.Failed("The device did not tell its services: status $status."))
        }
    }

    // Ending.

    /** The device or the system ended it. */
    fun lose(message: String) {
        val wasReady = isReady
        val error = if (wasReady) BluetoothError.NotConnected() else BluetoothError.Failed(message)
        end(error, message.takeIf { wasReady })
    }

    fun close() = close(BluetoothError.NotConnected())

    private fun close(error: BluetoothError) = end(error, null)

    private fun end(error: BluetoothError, message: String?) {
        synchronized(this) {
            if (isClosed) return
            isClosed = true
            gatt?.disconnect()
            gatt?.close()
        }
        opened.completeExceptionally(error)
        request?.answer?.completeExceptionally(error)
        ended(this, message)
    }

    // Values.

    private fun characteristic(value: ValueId, properties: Int): BluetoothGattCharacteristic {
        val service = uuidOf(value.service)?.let { gatt?.getService(it) }
        return uuidOf(value.value)?.let { service?.getCharacteristic(it) }
            ?.takeIf { it.properties and properties != 0 }
            ?: throw BluetoothError.NoSuchValue()
    }

    /** Sends a request with [start], which returns whether Android took it, and waits for the answer. */
    private suspend fun ask(value: UUID?, start: (BluetoothGatt) -> Boolean): ByteArray = turn.withLock {
        val current = gatt?.takeIf { isReady } ?: throw BluetoothError.NotConnected()
        val request = Request(value)
        this.request = request
        try {
            if (!start(current)) throw BluetoothError.Failed("Android did not take the request.")
            // It ended while the request started.
            if (isClosed) throw BluetoothError.NotConnected()
            withTimeoutOrNull(ANSWER_MILLIS) { request.answer.await() } ?: throw BluetoothError.TimedOut()
        } finally {
            this.request = null
        }
    }

    private fun answer(value: UUID?, status: Int, bytes: ByteArray = ByteArray(0)) {
        // An answer after its time belongs to nobody.
        val request = request?.takeIf { it.value == value } ?: return
        if (status == BluetoothGatt.GATT_SUCCESS) {
            request.answer.complete(bytes)
        } else {
            request.answer.completeExceptionally(
                BluetoothError.Failed("The device answered with status $status.")
            )
        }
    }

    suspend fun read(value: ValueId): ByteArray {
        val characteristic = characteristic(value, BluetoothGattCharacteristic.PROPERTY_READ)
        return ask(characteristic.uuid) { it.readCharacteristic(characteristic) }
    }

    override fun onCharacteristicRead(
        gatt: BluetoothGatt,
        characteristic: BluetoothGattCharacteristic,
        value: ByteArray,
        status: Int
    ) = answer(characteristic.uuid, status, value)

    /** Before Android 13. */
    @Deprecated("Android 13 replaced it.")
    @Suppress("DEPRECATION")
    override fun onCharacteristicRead(
        gatt: BluetoothGatt,
        characteristic: BluetoothGattCharacteristic,
        status: Int
    ) = answer(characteristic.uuid, status, characteristic.value ?: ByteArray(0))

    suspend fun write(value: ValueId, bytes: ByteArray) {
        val confirmed = BluetoothGattCharacteristic.PROPERTY_WRITE
        val characteristic =
            characteristic(value, confirmed or BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE)
        val type = if (characteristic.properties and confirmed != 0) {
            BluetoothGattCharacteristic.WRITE_TYPE_DEFAULT
        } else {
            BluetoothGattCharacteristic.WRITE_TYPE_NO_RESPONSE
        }
        ask(characteristic.uuid) { it.put(characteristic, bytes, type) }
    }

    private fun BluetoothGatt.put(
        characteristic: BluetoothGattCharacteristic,
        bytes: ByteArray,
        type: Int
    ): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return writeCharacteristic(characteristic, bytes, type) == BluetoothStatusCodes.SUCCESS
        }
        @Suppress("DEPRECATION")
        return characteristic.run {
            writeType = type
            value = bytes
            writeCharacteristic(this)
        }
    }

    // Android also calls it for a write without an answer, once there is room for the next.
    override fun onCharacteristicWrite(
        gatt: BluetoothGatt,
        characteristic: BluetoothGattCharacteristic,
        status: Int
    ) = answer(characteristic.uuid, status)

    suspend fun watch(value: ValueId, isOn: Boolean) {
        val notify = BluetoothGattCharacteristic.PROPERTY_NOTIFY
        val characteristic =
            characteristic(value, notify or BluetoothGattCharacteristic.PROPERTY_INDICATE)
        // The device sends changes when this descriptor says so, and Android passes them on.
        val switch = characteristic.getDescriptor(SWITCH) ?: throw BluetoothError.NoSuchValue()
        val content = when {
            !isOn -> BluetoothGattDescriptor.DISABLE_NOTIFICATION_VALUE
            characteristic.properties and notify != 0 -> BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
            else -> BluetoothGattDescriptor.ENABLE_INDICATION_VALUE
        }
        ask(characteristic.uuid) {
            it.setCharacteristicNotification(characteristic, isOn) && it.put(switch, content)
        }
    }

    private fun BluetoothGatt.put(descriptor: BluetoothGattDescriptor, bytes: ByteArray): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return writeDescriptor(descriptor, bytes) == BluetoothStatusCodes.SUCCESS
        }
        @Suppress("DEPRECATION")
        return descriptor.run {
            value = bytes
            writeDescriptor(this)
        }
    }

    override fun onDescriptorWrite(gatt: BluetoothGatt, descriptor: BluetoothGattDescriptor, status: Int) =
        answer(descriptor.characteristic.uuid, status)

    override fun onCharacteristicChanged(
        gatt: BluetoothGatt,
        characteristic: BluetoothGattCharacteristic,
        value: ByteArray
    ) = changes.send(
        ValueChange(device, characteristic.service.uuid.text, characteristic.uuid.text, value)
    )

    /** Before Android 13. */
    @Deprecated("Android 13 replaced it.")
    @Suppress("DEPRECATION")
    override fun onCharacteristicChanged(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic) {
        // From Android 13 the system calls both.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            onCharacteristicChanged(gatt, characteristic, characteristic.value.copyOf())
        }
    }

    suspend fun signal(): Int = ask(null) { it.readRemoteRssi() }.first().toInt()

    override fun onReadRemoteRssi(gatt: BluetoothGatt, rssi: Int, status: Int) =
        answer(null, status, byteArrayOf(rssi.toByte()))

    private fun android.bluetooth.BluetoothGattService.toService() = Service(
        id = uuid.text,
        values = characteristics.map {
            fun has(vararg properties: Int) = properties.any { property -> it.properties and property != 0 }
            ValueInfo(
                id = it.uuid.text,
                readable = has(BluetoothGattCharacteristic.PROPERTY_READ),
                writable = has(
                    BluetoothGattCharacteristic.PROPERTY_WRITE,
                    BluetoothGattCharacteristic.PROPERTY_WRITE_NO_RESPONSE
                ),
                watchable = has(
                    BluetoothGattCharacteristic.PROPERTY_NOTIFY,
                    BluetoothGattCharacteristic.PROPERTY_INDICATE
                )
            )
        }
    )

    private companion object {
        /** The most that Android asks for. */
        const val LONGEST_MTU = 517

        /** The time in which a device must answer by the Bluetooth standard. */
        const val ANSWER_MILLIS = 30_000L
        const val RETRY_MILLIS = 500L

        val SWITCH: UUID = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb")
    }
}
