---
title: MediaLibrary
description: The photos and videos of the library with thumbnails on iOS, Apple TV, and Android, and saving and deleting them, implemented in Swift and Kotlin.
generated: api media-library
---

```bash
npx crosstive add media-library
```

```tsx
import { MediaLibrary } from "@crosstive/media-library";
import { useState } from "react";
import { Alert, Button, Image, Platform } from "react-native";

export function NewestPhoto() {
  const [uri, setUri] = useState<string | null>(null);

  const show = async () => {
    try {
      const access = await MediaLibrary.requestPermission();
      if (access === "denied") return;
      const [newest] = await MediaLibrary.photos({ limit: 1 });
      if (newest) setUri(await MediaLibrary.thumbnail(newest.id, 512));
    } catch (error) {
      Alert.alert("Could not show the photo", String(error));
    }
  };

  if (Platform.OS === "web") return null; // a browser has no photo library
  return uri === null ? (
    <Button title="Show my newest photo" onPress={show} />
  ) : (
    <Image source={{ uri }} style={{ width: 256, height: 256 }} />
  );
}
```

## Setup

**iOS** requires two texts, in `crosstive.json`. `requestPermission` shows the
first, `save` the second, and the build stops when one is missing:

```json
{
  "ios": {
    "infoPlist": {
      "NSPhotoLibraryUsageDescription": "Choose from the photos on this device.",
      "NSPhotoLibraryAddUsageDescription": "Keep your pictures in your photo library."
    }
  }
}
```

Then build the app again.

**Android** needs nothing from you: the build adds the permission to read
images, and `requestPermission` shows the system prompt. In an app you
maintain by hand, `npx crosstive doctor` names the permission to add. Only an app
that [lists videos](#list-videos) adds one more.

`requestPermission` returns `granted`, `limited`, or `denied`. `permission` returns the
same without asking, and `not-asked` before the user answered. The answer is
a text, so compare it: `if ("denied")` is true too.

## Reading photos

`photos({ offset, limit })` returns up to `limit` photos, newest first, after
skipping `offset`, so pages follow one another. Unset, they are the newest 50:

```ts
const first = await MediaLibrary.photos({ limit: 30 });
const second = await MediaLibrary.photos({ offset: 30, limit: 30 });
```

A page shorter than `limit` is the last one. A call before the user allowed
the photos fails with `permission-denied`.

`thumbnail(id, size)` writes a JPEG that fits `size` pixels on its longer
side and returns its `file://` URI. The same photo and size return the same file
until the user edits the photo or the system deletes the file. For a full-screen
view, pass the screen's longer side in pixels.

`createdAt` is in milliseconds since 1970, as a JavaScript `Date` counts, or `null` when the
system does not know it:

```ts
const [newest] = await MediaLibrary.photos({ limit: 1 });
const taken = newest?.createdAt != null ? new Date(newest.createdAt) : null;
```

## List videos

`videos({ offset, limit })` pages through the videos the way `photos` does. Each has
its length in `durationMs`, and `thumbnail` takes its ID too.

**Android 13 and later** have a permission of their own for videos. The module does
not add it, so that an app that only shows photos does not ask for videos. Add it
in `crosstive.json` and build the app again:

```json
{
  "android": {
    "permissions": ["android.permission.READ_MEDIA_VIDEO"]
  }
}
```

`requestPermission` then asks for photos and videos in one prompt. Without the
entry `videos` fails with `failed`.

```tsx
import { MediaLibrary, type LibraryVideo } from "@crosstive/media-library";
import { useState } from "react";
import { Alert, Button, Image, Platform, Text, View } from "react-native";

type Shown = { video: LibraryVideo; uri: string | null };

export function NewestVideos() {
  const [shown, setShown] = useState<Shown[]>([]);

  const load = async () => {
    try {
      if ((await MediaLibrary.requestPermission()) === "denied") return;
      const videos = await MediaLibrary.videos({ limit: 10 });
      setShown(
        await Promise.all(
          videos.map(async (video) => ({
            video,
            // No picture: the video is only in iCloud, and the device is offline.
            uri: await MediaLibrary.thumbnail(video.id, 256).catch(() => null),
          })),
        ),
      );
    } catch (error) {
      Alert.alert("Could not list the videos", String(error));
    }
  };

  if (Platform.OS === "web") return null; // a browser has no photo library
  return (
    <View>
      <Button title="Show my newest videos" onPress={load} />
      {shown.map(({ video, uri }) => (
        <View key={video.id}>
          {uri && (
            <Image source={{ uri }} style={{ width: 128, height: 128 }} />
          )}
          <Text>{Math.round(video.durationMs / 1000)} seconds</Text>
        </View>
      ))}
    </View>
  );
}
```

## Save a photo or a video

`save(uri)` adds a copy of a `file://` photo or video to the library, on iOS and
Android, and returns its ID. It asks the user the first time, for less than reading
the library: the app may add and sees nothing. Do not call `requestPermission` for
it.

This example also uses [ImagePicker](/modules/image-picker). It
[needs two texts](/modules/image-picker#setup) in `crosstive.json`.

```bash
npx crosstive add image-picker
```

```tsx
import { ImagePicker } from "@crosstive/image-picker";
import { MediaLibrary, MediaLibraryError } from "@crosstive/media-library";
import { Alert, Button, Platform } from "react-native";

export function TakeAndKeep() {
  if (Platform.OS === "web" || Platform.isTV) return null;
  const take = async () => {
    try {
      const photo = await ImagePicker.capture();
      if (!photo) return; // the user closed the camera
      await MediaLibrary.save(photo.uri);
      Alert.alert("Saved to your photos");
    } catch (error) {
      if (
        error instanceof MediaLibraryError &&
        error.code === "permission-denied"
      ) {
        Alert.alert("Photos are off", "Allow adding photos in Settings.");
      } else {
        Alert.alert("Could not save the photo", String(error));
      }
    }
  };
  return <Button title="Take a photo" onPress={take} />;
}
```

The module finds out from the content what the file is, so its name does not
matter. For a file on a server, download it with
[Transfer](/modules/transfer) first. `thumbnail` takes the ID of what you saved
once the user also allowed reading.

### Save to an album

`album` names the album to add to, which is created when it is missing:

```ts
import { MediaLibrary, MediaLibraryError } from "@crosstive/media-library";
import { Platform } from "react-native";

export async function keepInAlbum(uri: string): Promise<string | null> {
  if (Platform.OS === "web" || Platform.isTV) return null;
  try {
    return await MediaLibrary.save(uri, { album: "Trips" });
  } catch (error) {
    if (
      error instanceof MediaLibraryError &&
      error.code === "permission-denied"
    ) {
      return MediaLibrary.save(uri); // without the album, which needs less
    }
    throw error;
  }
}
```

- **iOS** lets only an app that may read every photo use albums. With `album`,
  `save` asks for that access. If the user shares only some photos or none, it
  fails with `permission-denied` and saves nothing.
- **Android** asks for nothing more. The album is a folder in `Pictures` or
  `Movies`, so characters a folder name cannot have become `_`.

## Delete photos and videos

`remove(ids)` deletes what the user picked in your app, on iOS and Android. The
system shows its own question first. The result is `true` when all of them are gone
and `false` when the user declined. It needs the access of `requestPermission`.

```tsx
import { MediaLibrary, type Photo } from "@crosstive/media-library";
import { Alert, Button, Platform } from "react-native";

export function DeletePhotos({
  selected,
  onDeleted,
}: {
  selected: Photo[];
  onDeleted: () => void;
}) {
  if (Platform.OS === "web" || Platform.isTV) return null;
  const remove = async () => {
    try {
      const ids = selected.map((photo) => photo.id);
      if (await MediaLibrary.remove(ids)) onDeleted();
    } catch (error) {
      Alert.alert("Could not delete the photos", String(error));
    }
  };
  return (
    <Button
      title={`Delete ${selected.length}`}
      disabled={selected.length === 0}
      onPress={remove}
    />
  );
}
```

- **Pass all IDs in one call**, so the user answers once. Android 10 still asks
  about each file that another app added, and files the user agreed to before
  declining one are gone.
- **Android 9 and older ask nothing.** Show your own question there. They let no app
  delete from an SD card, so a photo there fails the call with `failed`, and nothing is
  deleted.
- **An ID that is no longer there** fails the call with `not-found`, and nothing is
  deleted.

## Errors

Every member rejects with a `MediaLibraryError`. A member the platform does not have
rejects with a `CrosstiveError` whose code is `unavailable`.

| Code                | When                                                                                              |
| ------------------- | ------------------------------------------------------------------------------------------------- |
| `permission-denied` | The user did not allow reading the photos, or adding to them for `save`                           |
| `busy`              | `requestPermission`, `remove`, and before Android 10 `save`: the app is not on screen             |
| `not-found`         | `thumbnail`, `remove`: nothing the app may read has this ID                                       |
| `unreadable`        | `save`: the file is missing, or is neither a photo nor a video. `thumbnail`: the photo is damaged |
| `failed`            | The system reported a failure; `message` says what it reported                                    |

## Platform notes

- **`limited` means the user shared only some photos**, and the calls see only
  those. iOS and Android 14 or later offer it; earlier Android versions return
  `granted` or `denied`.
- **Android 10 and later save without asking.** Earlier versions ask for the storage permission, which the build adds
  for them only.
- **Android 9 and older do not record how a video is turned**, so `width` and
  `height` of a portrait video may be swapped.
- **Apple TV shows the photos and videos of its user's iCloud account.** `save` and
  `remove` reject with `unavailable` there.
- **Browsers have no photo library**, so on the web every member rejects with
  `unavailable`. [ImagePicker](/modules/image-picker) lets the user choose a
  photo there.
