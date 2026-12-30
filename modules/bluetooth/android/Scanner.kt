package io.github.hyodotdev.crosstive.bluetooth

import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.le.BluetoothLeScanner
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.os.Build
import android.os.ParcelUuid
import android.os.SystemClock
import android.util.Log
import io.github.hyodotdev.crosstive.Broadcast
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeoutOrNull

/** The search for devices. Its caller has the permission. */
@SuppressLint("MissingPermission")
internal class Scanner(private val found: Broadcast<FoundDevice>) {
    private var running: Pair<BluetoothLeScanner, Results>? = null

    /** Returns once the search runs. */
    suspend fun start(adapter: BluetoothAdapter, services: List<String>?) {
        val results = begin(adapter, services)
        // Android tells only that a search failed, and a moment later.
        val error = withTimeoutOrNull(FAILURE_MILLIS) { results.failure.await() } ?: return
        synchronized(this) { if (running?.second === results) stop() }
        throw BluetoothError.Failed("Android did not start the search: error $error.")
    }

    @Synchronized
    private fun begin(adapter: BluetoothAdapter, services: List<String>?): Results {
        val filters = services?.map { service ->
            val id = uuidOf(service) ?: throw BluetoothError.InvalidInput("`$service` is not a UUID.")
            ScanFilter.Builder().setServiceUuid(ParcelUuid(id)).build()
        }
        stop()
        val scanner = adapter.bluetoothLeScanner ?: throw BluetoothError.Off()
        val settings = ScanSettings.Builder()
            .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
            .apply {
                // Also the devices that use the longer reach of Bluetooth 5.
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) setLegacy(false)
            }
            .build()
        val results = Results()
        scanner.startScan(filters, settings, results)
        running = scanner to results
        return results
    }

    @Synchronized
    fun stop() {
        val (scanner, results) = running ?: return
        running = null
        try {
            scanner.stopScan(results)
        } catch (error: RuntimeException) {
            // Bluetooth is off, or the user took the permission back.
            Log.d("CrosstiveBluetooth", "The search ended before", error)
        }
    }

    private inner class Results : ScanCallback() {
        /** The number of the error that ended the search. */
        val failure = CompletableDeferred<Int>()

        /** What was told of each device, without its signal, and when. */
        private val told = mutableMapOf<String, Pair<Any, Long>>()

        override fun onScanResult(callbackType: Int, result: ScanResult) {
            synchronized(this@Scanner) {
                // Android still hands over what it found before the search ended.
                if (running?.second === this) tell(result.toDevice())
            }
        }

        private fun tell(device: FoundDevice) {
            val now = SystemClock.elapsedRealtime()
            // A `ByteArray` equals only itself, a list what has the same content.
            val known = device.copy(signal = 0, manufacturerData = null) to device.manufacturerData?.toList()
            val last = told[device.id]
            // Devices announce themselves many times a second.
            if (last != null && last.first == known && now - last.second < 1000) return
            told[device.id] = known to now
            found.send(device)
        }

        override fun onScanFailed(errorCode: Int) {
            Log.w("CrosstiveBluetooth", "Android ended the search: error $errorCode")
            failure.complete(errorCode)
        }
    }

    private fun ScanResult.toDevice(): FoundDevice {
        val makers = scanRecord?.manufacturerSpecificData
        return FoundDevice(
            id = device.address,
            name = scanRecord?.deviceName ?: device.name,
            // 127 stands for a signal that could not be measured.
            signal = if (rssi == 127) -100 else rssi,
            services = scanRecord?.serviceUuids.orEmpty().map { it.uuid.text },
            manufacturerData = makers?.takeIf { it.size() > 0 }?.let {
                val maker = it.keyAt(0)
                byteArrayOf(maker.toByte(), (maker shr 8).toByte()) + it.valueAt(0)
            },
            connectable = Build.VERSION.SDK_INT < Build.VERSION_CODES.O || isConnectable
        )
    }

    private companion object {
        const val FAILURE_MILLIS = 300L
    }
}
