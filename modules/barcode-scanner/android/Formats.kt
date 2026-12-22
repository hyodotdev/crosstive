package io.github.hyodotdev.crosstive.barcodescanner

import com.google.mlkit.vision.barcode.BarcodeScanner
import com.google.mlkit.vision.barcode.BarcodeScannerOptions
import com.google.mlkit.vision.barcode.BarcodeScanning
import com.google.mlkit.vision.barcode.common.Barcode as MlKitBarcode

/** What ML Kit calls it. It has a name of its own for a UPC-A code, which is an EAN-13 here. */
private fun BarcodeFormat.mlKitFormats(): List<Int> = when (this) {
    BarcodeFormat.QR -> listOf(MlKitBarcode.FORMAT_QR_CODE)
    BarcodeFormat.AZTEC -> listOf(MlKitBarcode.FORMAT_AZTEC)
    BarcodeFormat.DATA_MATRIX -> listOf(MlKitBarcode.FORMAT_DATA_MATRIX)
    BarcodeFormat.PDF417 -> listOf(MlKitBarcode.FORMAT_PDF417)
    BarcodeFormat.EAN13 -> listOf(MlKitBarcode.FORMAT_EAN_13, MlKitBarcode.FORMAT_UPC_A)
    BarcodeFormat.EAN8 -> listOf(MlKitBarcode.FORMAT_EAN_8)
    BarcodeFormat.UPC_E -> listOf(MlKitBarcode.FORMAT_UPC_E)
    BarcodeFormat.CODE128 -> listOf(MlKitBarcode.FORMAT_CODE_128)
    BarcodeFormat.CODE39 -> listOf(MlKitBarcode.FORMAT_CODE_39)
    BarcodeFormat.CODE93 -> listOf(MlKitBarcode.FORMAT_CODE_93)
    BarcodeFormat.ITF -> listOf(MlKitBarcode.FORMAT_ITF)
    BarcodeFormat.CODABAR -> listOf(MlKitBarcode.FORMAT_CODABAR)
}

/** A scanner for [formats], every one when empty. Close it after use. */
internal fun scanner(formats: List<BarcodeFormat>): BarcodeScanner {
    val wanted = formats.ifEmpty { BarcodeFormat.entries }.flatMap { it.mlKitFormats() }
    val options = BarcodeScannerOptions.Builder()
        .setBarcodeFormats(wanted.first(), *wanted.drop(1).toIntArray())
        .build()
    return BarcodeScanning.getClient(options)
}

/** The code's format and text, or null when it holds no text. */
internal fun MlKitBarcode.content(): Pair<BarcodeFormat, String>? {
    val value = rawValue ?: return null
    val format = BarcodeFormat.entries.firstOrNull { format in it.mlKitFormats() } ?: return null
    return format to if (this.format == MlKitBarcode.FORMAT_UPC_A) "0$value" else value
}
