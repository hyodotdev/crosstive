# @crosstive/barcode-scanner

Reads QR codes and barcodes, from the camera in a view and from a picture, implemented in Swift and Kotlin, and in TypeScript on the web.

**Works on:** iOS, Android, Web.

```tsx
import { BarcodeScanner, BarcodeScannerView } from "@crosstive/barcode-scanner";
import { useEffect } from "react";

export function Scanner() {
  // The view shows the camera once the user allows it.
  useEffect(() => {
    BarcodeScanner.requestPermission().catch(console.warn);
  }, []);

  return (
    <BarcodeScannerView
      formats={["qr", "ean13"]}
      onScanned={({ value, format }) => console.log(format, value)}
      onFailed={({ reason }) => console.warn(reason)}
      style={{ flex: 1 }}
    />
  );
}
```

```ts
const codes = await BarcodeScanner.read("file:///path/to/picture.jpg"); // every format
```

Reading happens on the device. A code that stays in the picture is reported
once. A UPC-A code is an `ean13` that starts with `0`.

## Install

```bash
npx crosstive add barcode-scanner
npm install
```

iOS needs `NSCameraUsageDescription` under `ios.infoPlist` in
`crosstive.json`. Then build the app again: `npm run ios` or
`npm run android`. An app whose native projects you maintain by hand runs
`pod install` and `npx crosstive doctor`, which names what to add.

Setup, a complete scanner screen, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/barcode-scanner). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/barcode-scanner/generated/reference.md),
which is generated from the module's Rust spec.
