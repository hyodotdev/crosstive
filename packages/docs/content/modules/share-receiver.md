---
title: ShareReceiver
description: The app in the share sheet of other apps, receiving photos, videos, links, text, and files, implemented in Swift and Kotlin.
generated: api share-receiver
---

```bash
npx crosstive add share-receiver
```

```ts
import { ShareReceiver } from "@crosstive/share-receiver";

ShareReceiver.onReceived(({ url, text, files }) => {
  console.log(
    url,
    text,
    files.map((file) => file.name),
  );
});
```

After the next build, the app is in the share sheet of other apps. Choosing it opens the app with
what was shared. To share from your app, use [Sharing](/modules/sharing).

## Setup

Nothing is needed. To choose what the app takes, set `shareReceiver` in `crosstive.json`:

```json
{
  "shareReceiver": {
    "types": ["image", "video", "link"],
    "maxFiles": 10
  }
}
```

| Key        | What it does                                                                                                        |
| ---------- | ------------------------------------------------------------------------------------------------------------------- |
| `types`    | When the share sheet shows the app: `image`, `video`, `link`, `text`, and `file` for any other file. All unless set |
| `maxFiles` | The most files at once. `10` unless set; Android has no limit but `1`                                               |

### Signing for iOS

The share sheet starts a small program of its own, which the build adds to the app: an app extension
with the app's bundle ID and `.share`. It hands over the files through the app group `group.` and the
bundle ID.

Xcode makes both at Apple by itself when it signs automatically. If your team signs by hand, create the
ID `com.example.shop.share` and the group `group.com.example.shop`, give both the app and the
extension the group, and make a provisioning profile for each.

## What arrives

Listen when the app starts, at the top of a component that is always there. The first listener also
receives the share that opened the app.

- **`url`** is the link: what a browser shares, or the first link in a text, without the punctuation
  that follows it.
- **`text`** is the text, or `null` when it was only the link.
- **`title`** is a name the other app gave, such as the title of the page.
- **`files`** are copies in the app's cache. Each has a `uri`, a `name`, a `mimeType`, and a `size` in
  bytes.
- **`unreadableFiles`** counts files the other app offered but did not hand over.

**The copies are deleted a day later.** Move what the app keeps with
[FileSystem](/modules/file-system).

What arrives comes from another app, so treat it as you treat what a user types: check the kind and the
size of a file before the app uploads it, and open a link only when the user asks for it.

## Save what is shared

```tsx
import { type ReceivedShare, ShareReceiver } from "@crosstive/share-receiver";
import { useEffect, useState } from "react";
import { Image, Text, View } from "react-native";

export function Inbox() {
  const [shares, setShares] = useState<ReceivedShare[]>([]);

  useEffect(() => {
    const subscription = ShareReceiver.onReceived((share) =>
      setShares((shares) => [share, ...shares]),
    );
    return () => subscription.remove();
  }, []);

  return (
    <View>
      {shares.length === 0 && <Text>Share something from another app.</Text>}
      {shares.map((share, index) => (
        <View key={index}>
          <Text>{share.title ?? share.text ?? share.url}</Text>
          {share.files
            .filter((file) => file.mimeType?.startsWith("image/"))
            .map((file) => (
              <Image
                key={file.uri}
                source={{ uri: file.uri }}
                style={{ width: 96, height: 96 }}
              />
            ))}
        </View>
      ))}
    </View>
  );
}
```

## Platform notes

- **iOS** shows the app in the first row of the share sheet once the user picked it from "More", and
  orders the row itself. In the Simulator, Photos and Safari share to it as on a phone.
- **Android** shows the app at once. An app that shares a link gives it as text, so `url` is the first
  link in it. A file from an app that gives no access to it counts in `unreadableFiles`.
- **An app that keeps its native projects by hand** adds the extension to its Xcode project itself.
- **Apple TV and the web** have no share sheet an app can be in. There `onReceived` never calls.
