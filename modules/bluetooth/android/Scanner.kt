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

/** The search for devices. Its caller has the permission. */
@SuppressLint("MissingPermission")
internal class Scanner(private val found: Broadcast<FoundDevice>) {
    private var running: Pair<BluetoothLeScanner, Results>? = null

    @Synchronized
    fun start(adapter: BluetoothAdapter, services: List<String>?) {
        val filters = services?.map { service ->
            val id = uuidOf(service) ?: throw BluetoothError.Failed("A service is not a UUID.")
            ScanFilter.Builder().setServiceUuid(ParcelUuid(id)).build()
        }
        stop()
        val scanner = adapter.bluetoothLeScanner ?: throw BluetoothError.Off()
        val settings = ScanSettings.Builder()
            .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
            // Also the devices that use the longer reach of Bluetooth 5.
            .setLegacy(false)
            .build()
        val results = Results()
        scanner.startScan(filters, settings, results)
        running = scanner to results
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
        /** What was told of each device, without its signal, and when. */
        private val told = mutableMapOf<String, Pair<FoundDevice, Long>>()

        override fun onScanResult(callbackType: Int, result: ScanResult) {
            val device = result.toDevice()
            val now = SystemClock.elapsedRealtime()
            val known = device.copy(signal = 0)
            val last = told[device.id]
            // Devices announce themselves many times a second.
            if (last != null && last.first == known && now - last.second < 1000) return
            told[device.id] = known to now
            found.send(device)
        }

        override fun onScanFailed(errorCode: Int) {
            Log.w("CrosstiveBluetooth", "Android ended the search: error $errorCode")
        }
    }

    private fun ScanResult.toDevice(): FoundDevice {
        val makers = scanRecord?.manufacturerSpecificData
        return FoundDevice(
            id = device.address,
            name = scanRecord?.deviceName ?: device.name,
            signal = rssi,
            services = scanRecord?.serviceUuids.orEmpty().map { it.uuid.text },
            manufacturerData = makers?.takeIf { it.size() > 0 }?.let {
                val maker = it.keyAt(0)
                byteArrayOf(maker.toByte(), (maker shr 8).toByte()) + it.valueAt(0)
            },
            connectable = Build.VERSION.SDK_INT < Build.VERSION_CODES.O || isConnectable
        )
    }
}
