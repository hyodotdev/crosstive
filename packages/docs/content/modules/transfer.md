---
title: Transfer
description: File downloads and uploads with progress and cancel on iOS, Android, Apple TV, and the web.
generated: api transfer
---

```bash
npx crosstive add transfer file-system
```

```ts
import { FileSystem } from "@crosstive/file-system";
import { Transfer } from "@crosstive/transfer";

const file = await Transfer.download(
  "picture",
  "https://crosstive.hyo.dev/platforms.webp",
  FileSystem.documentDirectory() + "platforms.webp",
);
file.size; // bytes

const answer = await Transfer.upload(
  "picture-copy",
  file.uri,
  "https://example.com/files", // your server
  { field: "file" },
);
answer.status; // what your server answered, such as 201
```

The first argument is an ID you choose. Progress events carry it, and `cancel`
takes it. Use one ID for each transfer that runs at the same time.

## Setup

- **`https://` URLs** need nothing.
- **`http://` URLs** are blocked by iOS, and by Android in a release build,
  until [the app allows the server](#allow-a-server-without-https).
- **On the web**, a `file://` URI is a file of the
  [FileSystem](/modules/file-system) module, so the app needs it too. A server
  on another origin has to allow the site; see [platform notes](#platform-notes).

### Allow a server without HTTPS

Allow only the servers you need. For iOS, in `crosstive.json`:

```json
{
  "ios": {
    "infoPlist": {
      "NSAppTransportSecurity": {
        "NSAllowsLocalNetworking": true,
        "NSExceptionDomains": {
          "files.example.com": { "NSExceptionAllowsInsecureHTTPLoads": true }
        }
      }
    }
  }
}
```

For Android, name a file in
[`native/android/AndroidManifest.xml`](/getting-started/native-code):

```xml
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
  <application android:networkSecurityConfig="@xml/network_security_config" />
</manifest>
```

and write it, `native/android/res/xml/network_security_config.xml`:

```xml
<network-security-config>
  <domain-config cleartextTrafficPermitted="true">
    <domain includeSubdomains="false">files.example.com</domain>
    <domain includeSubdomains="false">localhost</domain>
    <domain includeSubdomains="false">10.0.2.2</domain>
  </domain-config>
</network-security-config>
```

`NSAllowsLocalNetworking`, `localhost`, and `10.0.2.2` let a development build
reach Metro: these settings replace the ones Crosstive makes.

## Download with progress and cancel

```tsx
import { FileSystem } from "@crosstive/file-system";
import { Transfer, TransferError } from "@crosstive/transfer";
import { useEffect, useState } from "react";
import { Button, Text } from "react-native";

const ID = "picture";
const URL = "https://crosstive.hyo.dev/platforms.webp";

export function Picture() {
  const [status, setStatus] = useState("Not downloaded");
  const [isRunning, setRunning] = useState(false);

  useEffect(() => {
    const progress = Transfer.onProgressed(({ id, bytes, total }) => {
      if (id !== ID) return;
      // `total` is null when the server did not tell.
      setStatus(
        total ? `${Math.round((bytes / total) * 100)}%` : `${bytes} bytes`,
      );
    });
    return () => {
      progress.remove();
      Transfer.cancel(ID);
    };
  }, []);

  const start = async () => {
    setRunning(true);
    try {
      const to = FileSystem.documentDirectory() + "platforms.webp";
      const { size } = await Transfer.download(ID, URL, to);
      setStatus(`Downloaded ${size} bytes`);
    } catch (error) {
      if (!(error instanceof TransferError)) throw error;
      if (error.code === "cancelled") setStatus("Cancelled");
      else if (error.code === "http-status")
        setStatus(`The server answered ${error.status}`);
      else setStatus(`Failed: ${error.message}`);
    } finally {
      setRunning(false);
    }
  };

  return (
    <>
      <Text>{status}</Text>
      {isRunning ? (
        <Button title="Cancel" onPress={() => Transfer.cancel(ID)} />
      ) : (
        <Button title="Download" onPress={start} />
      )}
    </>
  );
}
```

- **The file appears when it is complete.** Until then a file that was there
  before stays as it is, also when the download fails.
- **The directory has to exist.** Make one with `FileSystem.makeDirectory`.
- **A status outside 200 to 299** writes no file and fails with `http-status`.

## Go on where a download stopped

With `resume: true`, a download that fails, is cancelled, or ends with the app
leaves what has arrived. The next download of the same URL to the same file
that sets `resume` asks the server only for the rest:

```tsx
import { FileSystem } from "@crosstive/file-system";
import { Transfer, TransferError } from "@crosstive/transfer";
import { useState } from "react";
import { Button, Text } from "react-native";

const ID = "course";
const URL = "https://example.com/course.mp4"; // your file

export function Course() {
  const [status, setStatus] = useState("Not downloaded");

  const start = async () => {
    try {
      setStatus("Downloading");
      const to = FileSystem.documentDirectory() + "course.mp4";
      const { size } = await Transfer.download(ID, URL, to, { resume: true });
      setStatus(`Downloaded ${size} bytes`);
    } catch (error) {
      if (!(error instanceof TransferError)) throw error;
      if (error.code === "busy") return; // It is still running.
      setStatus("Stopped. Tap to go on.");
    }
  };

  return (
    <>
      <Text>{status}</Text>
      <Button title="Download" onPress={start} />
    </>
  );
}
```

- **The parts of two versions are never mixed.** The server has to name the
  version of the file with a strong `ETag` or a `Last-Modified` header. When
  the file has changed, or the server names no version or sends no parts, the
  download starts again by itself.
- **A URL that is new each time**, as signed ones are, starts again too.
- **`bytes`** of the progress counts what was there already, and `status` is
  206 when only the rest came.
- **What has arrived is in the app's caches** until the download succeeds. The
  system may clear them when space is low; then it starts again.
- **On the web it always starts again**: a browser hands over a file only once
  it is complete.

Without `resume`, what has arrived is deleted.

## Upload

Without `field`, the body of the request is the file. That is what a signed URL
of a storage service expects:

```ts
await Transfer.upload("photo", photo.uri, signedUrl, {
  method: "put",
  mimeType: "image/jpeg",
});
```

With `field`, the body is a form (`multipart/form-data`) with the file in that
field:

```ts
import { Transfer, TransferError } from "@crosstive/transfer";

/** `uri` is a file on the device, and `token` what your server knows the user by. */
export async function sendPhoto(uri: string, token: string) {
  try {
    const { status, body } = await Transfer.upload(
      "photo",
      uri,
      "https://example.com/photos",
      {
        headers: { Authorization: `Bearer ${token}` },
        field: "photo",
        fields: { album: "Summer", public: "true" },
        fileName: "beach.jpg",
      },
    );
    if (status === 201) {
      const { id } = JSON.parse(body);
    } else {
      // The server refused it, and `body` may say why.
    }
  } catch (error) {
    if (error instanceof TransferError && error.code === "timed-out") {
      // Offer to try again.
    } else {
      throw error;
    }
  }
}
```

- **An upload does not fail because of the status.** Check `status` yourself.
- **The type** comes from the name of the file unless you set `mimeType`. A
  `Content-Type` in `headers` goes before both, except for a form, which writes
  its own.
- **The answer is text** in memory, so an upload suits servers that answer
  with something short.

## Progress

`onProgressed` fires for every transfer, at most ten times a second for each,
and once with `bytes` equal to `total` when it is complete. No progress comes
after the promise has settled.

- **A download is complete** when the file is in its place.
- **An upload is complete** when everything is sent. The promise resolves
  later, once the server has answered. The bytes of a form include its fields.
- **`total` is `null`** when the server does not tell, or when it compresses
  the answer. On iOS and Android, the header `Accept-Encoding: identity` asks
  it not to.

## Timeout and cancel

- **`timeoutMs` counts the time in which nothing arrives and nothing is
  sent**, not the whole transfer: a slow one that moves goes on. It is one
  minute unless you set it, and `0` turns it off.
- **`cancel` fails the transfer with `cancelled`**, and the ID is free again
  at once. No progress comes after `cancel`. When the whole file has arrived
  and is being put in place, it is too late: the download succeeds.
- **A reload of the JavaScript** cancels every transfer.

## Errors

| `code`            | When                                                                                                                        |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `cancelled`       | `cancel` stopped it                                                                                                         |
| `busy`            | A transfer with this ID is running, or, except in a browser, one with `resume` of the same URL to the same file             |
| `invalid-input`   | The URL is not `http` or `https`, a header is malformed, `fields` is set without `field`, or `resume` with a `Range` header |
| `file-unreadable` | The file to upload is missing, a directory, or not the app's to read                                                        |
| `file-unwritable` | The directory is missing, or the storage or a browser's memory is full; `message` says which                                |
| `http-status`     | The server answered a download with `status`                                                                                |
| `timed-out`       | Nothing moved for `timeoutMs`                                                                                               |
| `network`         | The server was not reached, or the connection broke; in a browser, also when it refuses the site                            |

## Platform notes

- **In the background a transfer does not run for long.** iOS pauses the app
  after about 30 seconds. Android freezes it some time after it leaves the
  screen, and cuts its network while the phone lies unused. When the app
  returns, the transfer goes on, or it fails with `network` or `timed-out` and
  [`resume`](#go-on-where-a-download-stopped) saves what a download has.
- **A transfer ends with the app**, which either system may end in the
  background.
- **On iOS 17 and older**, calls made without `await` may arrive in another
  order: `await Transfer.cancel(id)` before you use the ID again.
- **iOS writes a form to a temporary file** before it sends it, so an upload
  with `field` needs free space the size of the file.
- **Android also uploads `content://` URIs**, and the web `blob:` and `data:`
  ones.
- **Cookies** are those of `fetch` on iOS and Android. In a browser they go
  only to the site's own origin.
- **On Android, a redirect to another server** leaves out the `Authorization`
  header and sends the other `headers` along.
- **On the web, a server on another origin** has to send
  `Access-Control-Allow-Origin`, and answer the `OPTIONS` request the browser
  sends before an upload with the method and headers you use. `headers` of an
  answer holds only what `Access-Control-Expose-Headers` lists. Otherwise the
  transfer fails with `network`; the browser's console says why.
- **On the web a file is in memory** while it moves, so keep files below a few
  hundred megabytes.
