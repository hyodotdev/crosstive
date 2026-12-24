---
title: BarcodeScanner
description: Reads QR codes and barcodes on the device, from the camera in a view and from a picture. Implemented in Swift and Kotlin, and in TypeScript on the web, in browsers that can detect barcodes.
generated: api barcode-scanner
---

```bash
npx crosstive add barcode-scanner
```

```tsx
import { BarcodeScanner, BarcodeScannerView } from "@crosstive/barcode-scanner";
import { useEffect } from "react";

export function QrScanner() {
  // The view shows the camera once the user allows it.
  useEffect(() => {
    BarcodeScanner.requestPermission().catch(console.warn);
  }, []);

  return (
    <BarcodeScannerView
      formats={["qr"]}
      onScanned={({ value }) => console.log(value)}
      style={{ flex: 1 }}
    />
  );
}
```

## Setup

- **iOS** requires `NSCameraUsageDescription`, also in an app that only calls
  `read`: the build stops without it. Add its text in `crosstive.json` and build
  the app again.

  ```json
  {
    "ios": {
      "infoPlist": {
        "NSCameraUsageDescription": "Scan the code on your ticket."
      }
    }
  }
  ```

- **Android** needs nothing from you: the build adds the `CAMERA` permission. In
  an app you maintain by hand, `npx crosstive doctor` names it. The model that
  reads the codes is part of the app, so scanning works offline and on devices
  without Google Play.
- **The web** needs an `https://` page or `localhost`, and a browser with the
  Barcode Detection API. See [the web](#the-web).

`read`, for pictures, needs no permission.

## A scanner screen

The view shows the camera as soon as the user has allowed it. This screen asks,
scans one code, and shows it until the user goes on:

```tsx
import {
  BarcodeScanner,
  BarcodeScannerView,
  type Barcode,
  type CameraFailure,
} from "@crosstive/barcode-scanner";
import { useEffect, useState } from "react";
import {
  Button,
  Linking,
  Platform,
  StyleSheet,
  Text,
  View,
} from "react-native";

export function ScannerScreen() {
  const [asked, setAsked] = useState(false);
  const [code, setCode] = useState<Barcode | null>(null);
  const [failure, setFailure] = useState<CameraFailure | null>(null);
  const [torch, setTorch] = useState(false);
  const [hasTorch, setHasTorch] = useState(false);

  useEffect(() => {
    BarcodeScanner.requestPermission()
      .catch(console.warn) // the view says what is wrong
      .finally(() => setAsked(true));
  }, []);

  if (!asked) return null;
  return (
    <View style={styles.screen}>
      <BarcodeScannerView
        formats={["qr", "ean13"]}
        torch={torch}
        paused={code !== null}
        onStarted={(camera) => {
          setHasTorch(camera.hasTorch);
          setFailure(null);
        }}
        onScanned={setCode}
        onFailed={setFailure}
        style={styles.camera}
      />
      {failure !== null && <Text>{failure.message}</Text>}
      {failure?.reason === "permission-denied" && Platform.OS !== "web" && (
        <Button title="Settings" onPress={() => Linking.openSettings()} />
      )}
      {code !== null && (
        <>
          <Text>
            {code.format}: {code.value}
          </Text>
          <Button title="Scan another" onPress={() => setCode(null)} />
        </>
      )}
      {hasTorch && (
        <Button
          title={torch ? "Light off" : "Light on"}
          onPress={() => setTorch(!torch)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  camera: { flex: 1 },
});
```

Keep the view on the screen after a refusal: it starts by itself when the user
allows the camera in the settings and comes back.

Check what a code holds before you use it: anyone can print one. Open a link
from a code only after the user has seen its address.

## The permission

`requestPermission()` returns the access, and asks when the user can still answer.
The answer is a text, so compare it: `if ("denied")` is true too. A call made
while the question is open waits for that answer. `permission()` never asks, so a screen can say first what the camera is
for:

```ts
const explainFirst = (await BarcodeScanner.permission()) === "not-asked";
```

| Access      | Meaning                                                                                                                                       |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `granted`   | The app may use the camera                                                                                                                    |
| `denied`    | The user refused. Android asks once more when you call `requestPermission`; after that only the settings (`Linking.openSettings()`) change it |
| `not-asked` | The app has not asked, the user closed Android's question without an answer, or the browser does not tell                                     |

## The view

| Prop      | Does                                                                                    |
| --------- | --------------------------------------------------------------------------------------- |
| `formats` | The formats to look for. Every one unless set; a short list is faster and misreads less |
| `camera`  | `"back"` unless set, or `"front"`                                                       |
| `torch`   | Turns on the light, where the camera has one                                            |
| `zoom`    | From `1`, the normal lens, up to `maxZoom` of `onStarted`                               |
| `paused`  | Turns the camera off and keeps the view                                                 |

The picture fills the view and is cut off at its edges. The view has no frame,
button, or sound of its own: lay your own views over it. It takes its size from
`style`.

The camera runs only while the view is on screen, the app is in front, and
`paused` is not set. Otherwise it is off, and so is the light.

### Events

- **`onScanned`** reports a code when it comes into the picture. While it stays
  it is not reported again; after it was gone for a second it is. `bounds` is
  the code's place in points of the view, from its top left corner. Two codes
  in the picture are two events.
- **`onStarted`** reports that the picture shows, and what the camera can do:
  `hasTorch` and `maxZoom`. It comes again each time the camera starts again.
- **`onFailed`** reports why there is no picture:

| `reason`            | When                                                                      | Then                                                                               |
| ------------------- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `permission-denied` | The user refused the camera, or the app has not asked                     | The view starts by itself when the app comes to the front with the permission      |
| `unavailable`       | The device has no such camera, or the browser cannot scan these `formats` | Offer another way, such as typing the code                                         |
| `in-use`            | Another app has the camera, or shares the screen on iPad                  | iOS and Android start again when it is free; on the web, pause and resume the view |
| `other`             | Another failure; `message` says which                                     | Pause and resume the view to try again                                             |

Show one `BarcodeScannerView` at a time: most devices run one camera only.

## Read a picture

```ts
import {
  BarcodeScanner,
  BarcodeScannerError,
} from "@crosstive/barcode-scanner";

export async function codeIn(uri: string): Promise<string | null> {
  try {
    const codes = await BarcodeScanner.read(uri, ["qr"]);
    return codes[0]?.value ?? null; // an empty list when there is no code
  } catch (error) {
    if (
      error instanceof BarcodeScannerError &&
      error.code === "image-unreadable"
    )
      return null; // not a picture, or the file is gone
    throw error;
  }
}
```

Leave out `formats` to look for every one. `uri` is a `file://` URI, on
Android also a `content://` one, and on the web any address the page can
`fetch`, such as `blob:`. Download a picture from the internet with
[Transfer](/modules/transfer) first.
`bounds` is in pixels of the picture the way it is shown, from its top left
corner.

## Formats

| Format                        | Found on                                 |
| ----------------------------- | ---------------------------------------- |
| `qr`                          | Links, payments, tickets                 |
| `aztec`                       | Train and plane tickets                  |
| `data-matrix`                 | Small parts, medicine                    |
| `pdf417`                      | Boarding passes, driver's licenses       |
| `ean13`                       | Products; also every UPC-A code          |
| `ean8`, `upc-e`               | Small products                           |
| `code128`, `code39`, `code93` | Logistics, industry                      |
| `itf`                         | Cartons                                  |
| `codabar`                     | Libraries; with the camera from iOS 15.4 |

A **UPC-A** code, the 12 digits on products in North America, is an EAN-13 code
that starts with `0`, and every platform reports it so: `036000291452` arrives
as `ean13` with the value `0036000291452`. A code whose content is not text is
not reported.

## Errors

| Code               | When                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------- |
| `image-unreadable` | `read` got no picture: the file is gone, is not a picture, or the app may not read it |
| `unavailable`      | On the web: the browser cannot scan, or not the formats asked for                     |
| `busy`             | `requestPermission` while the app is not on screen                                    |
| `failed`           | The system or the browser reported a failure; `message` holds it                      |

## The web

The view and `read` use the browser's `BarcodeDetector`. Chrome has it on
Android, macOS, and ChromeOS. Where a browser lacks it, `available` returns
`false`, `read` and `requestPermission` reject with `unavailable`, and the view
reports `onFailed` with `unavailable`. The formats depend on the system below
the browser.

The browser asks for the camera when the view starts if the page has not asked
before. `torch` and `zoom` work where the browser offers them for the camera,
which is mostly Chrome on Android. A computer's camera has no side, so `camera`
is a wish there.

## Platform notes

- **Apple TV** has no camera for this: every call rejects with `unavailable`, and
  the view draws nothing.
- **iOS** scans with AVFoundation and reads pictures with Vision. On an iPhone
  with an ultra wide lens the system changes to it for a code held close; `zoom`
  `1` is still the normal lens.
- **Android** uses CameraX and ML Kit. The model adds a few megabytes to the
  app.
- **When the screen turns**, the picture stays upright and `bounds` follows it.
- **The front camera** shows a mirrored picture, and `bounds` follows it.
- **Large pictures** are read at 4096 pixels on the longest side at most on iOS
  and Android. A tiny code in a very large picture can be missed; crop it first.
- **Reloading the JavaScript** removes the view and turns the camera off.
- **Simulators** have no camera: `available` is `false` on iOS, while `read`
  needs none. The Android emulator shows a virtual room.

## Coming from `expo-camera`

- `permission()` and `requestPermission()` replace `useCameraPermissions`.
- `BarcodeScannerView` only scans; it takes no photos and records no video.
- `onScanned` fires once per code while it stays, where `onBarcodeScanned`
  fires for every frame. You need no `scanned` flag.
- `formats` replaces `barcodeScannerSettings.barcodeTypes`, with the names in
  the table above. `upc_a` is `ean13`.
- `BarcodeScanner.read` replaces `scanFromURLAsync` and reads every format on
  iOS too, not only QR codes.
- `torch` replaces `enableTorch`, and `zoom` counts from `1`, the normal lens, in
  place of `0` to `1`.
