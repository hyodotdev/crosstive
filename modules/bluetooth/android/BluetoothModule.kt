package io.github.hyodotdev.crosstive.bluetooth

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothManager
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.ContextCompat
import io.github.hyodotdev.crosstive.Broadcast
import io.github.hyodotdev.crosstive.Crosstive
import io.github.hyodotdev.crosstive.PermissionAccess
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.flow.Flow

/** The Kotlin implementation of the Bluetooth module. */
// `adapter()` checks the permissions; lint does not follow it.
@SuppressLint("MissingPermission")
class BluetoothModule : BluetoothSpec {
    private val context get() = Crosstive.applicationContext
    private val states = Broadcast<BluetoothState>()
    private val devices = Broadcast<FoundDevice>()
    private val disconnections = Broadcast<Disconnection>()
    private val changes = Broadcast<ValueChange>()
    private val scanner = Scanner(devices)
    private val connections = ConcurrentHashMap<String, Connection>()

    private val switch by lazy {
        val receiver = object : BroadcastReceiver() {
            override fun onReceive(context: Context, intent: Intent) {
                when (intent.getIntExtra(BluetoothAdapter.EXTRA_STATE, BluetoothAdapter.ERROR)) {
                    BluetoothAdapter.STATE_ON -> states.send(BluetoothState.ON)

                    BluetoothAdapter.STATE_OFF -> {
                        // Not every phone tells it to the connections.
                        connections.values.forEach { it.lose("Bluetooth was turned off.") }
                        states.send(BluetoothState.OFF)
                    }
                }
            }
        }
        val filter = IntentFilter(BluetoothAdapter.ACTION_STATE_CHANGED)
        ContextCompat.registerReceiver(context, receiver, filter, ContextCompat.RECEIVER_EXPORTED)
    }

    private val hardware: BluetoothAdapter?
        get() = context.getSystemService(BluetoothManager::class.java)?.adapter?.takeIf {
            context.packageManager.hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE)
        }

    override suspend fun state(): BluetoothState {
        val adapter = hardware ?: return BluetoothState.UNAVAILABLE
        val access = PERMISSIONS.map { Crosstive.permissionAccess(it) }
        return when {
            PermissionAccess.DENIED in access -> BluetoothState.DENIED
            PermissionAccess.NOT_ASKED in access -> BluetoothState.NOT_ASKED
            adapter.isEnabled -> BluetoothState.ON
            else -> BluetoothState.OFF
        }
    }

    override fun stateChanged(): Flow<BluetoothState> {
        switch
        return states.flow
    }

    override suspend fun requestPermission(): BluetoothPermission {
        if (hardware == null) throw BluetoothError.Unavailable()
        Crosstive.requestPermissions(*PERMISSIONS)
        return if (isAllowed()) BluetoothPermission.GRANTED else BluetoothPermission.DENIED
    }

    private fun isAllowed() = PERMISSIONS.all {
        context.checkSelfPermission(it) == PackageManager.PERMISSION_GRANTED
    }

    /** Bluetooth that is ready to use. */
    private fun adapter(): BluetoothAdapter {
        val adapter = hardware ?: throw BluetoothError.Unavailable()
        if (!isAllowed()) throw BluetoothError.PermissionDenied()
        if (!adapter.isEnabled) throw BluetoothError.Off()
        switch
        return adapter
    }

    override suspend fun startScan(options: ScanOptions?) = scanner.start(adapter(), options?.services)

    override suspend fun stopScan() {
        scanner.stop()
        devices.delivered()
    }

    override fun found(): Flow<FoundDevice> = devices.flow

    override suspend fun connect(device: String, options: ConnectOptions?): List<Service> {
        val adapter = adapter()
        if (!BluetoothAdapter.checkBluetoothAddress(device)) throw BluetoothError.NotFound()
        val connection = connections.getOrPut(device) {
            Connection(device, changes) { connection, message ->
                connections.remove(device, connection)
                if (message != null) disconnections.send(Disconnection(device, message))
            }
        }
        return connection.open(context, adapter, options?.timeoutMs ?: 15_000.0)
    }

    override suspend fun disconnect(device: String) {
        connections[device]?.close()
        changes.delivered()
    }

    override fun disconnected(): Flow<Disconnection> = disconnections.flow

    private fun connection(device: String) =
        connections[device]?.takeIf { it.isReady } ?: throw BluetoothError.NotConnected()

    override suspend fun read(value: ValueId): ByteArray = connection(value.device).read(value)

    override suspend fun write(value: ValueId, bytes: ByteArray) =
        connection(value.device).write(value, bytes)

    override suspend fun watch(value: ValueId) {
        connection(value.device).watch(value, true)
        changes.delivered()
    }

    override suspend fun unwatch(value: ValueId) {
        connection(value.device).watch(value, false)
        changes.delivered()
    }

    override fun valueChanged(): Flow<ValueChange> = changes.flow

    override suspend fun maxWriteLength(device: String): UInt = connection(device).maxWriteLength

    override suspend fun signal(device: String): Int = connection(device).signal()

    override fun javaScriptStopped() {
        scanner.stop()
        connections.values.forEach(Connection::close)
    }

    private companion object {
        /** Before Android 12 a search needed the location. */
        val PERMISSIONS = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            arrayOf(Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT)
        } else {
            arrayOf(Manifest.permission.ACCESS_FINE_LOCATION)
        }
    }
}
