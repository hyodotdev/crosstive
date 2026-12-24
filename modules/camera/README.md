# @crosstive/camera

Shows the camera inside the app, takes photos, and records videos, implemented in Swift and Kotlin, and in TypeScript on the web.

**Works on:** iOS, Android, Web.

```tsx
import { Camera, CameraView } from "@crosstive/camera";
import { useEffect } from "react";
import { Button, View } from "react-native";

export function Snapshot() {
  // The view shows the camera once the user allows it.
  useEffect(() => {
    Camera.requestPermission().catch(console.warn);
  }, []);

  const take = async () => {
    const photo = await Camera.takePhoto();
    console.log(photo.uri, photo.width, photo.height);
  };

  return (
    <View style={{ flex: 1 }}>
      <CameraView style={{ flex: 1 }} />
      <Button title="Take a photo" onPress={take} />
    </View>
  );
}
```

For one photo without a screen of your own, the system's camera is less work:
`capture` of [`@crosstive/image-picker`](https://crosstive.hyo.dev/modules/image-picker).

## Install

```bash
npx crosstive add camera
npm install
```

iOS needs `NSCameraUsageDescription` and `NSMicrophoneUsageDescription` under
`ios.infoPlist` in `crosstive.json`. Then build the app again: `npm run ios` or
`npm run android`. An app whose native projects you maintain by hand runs
`pod install` and `npx crosstive doctor`, which names what to add.

Setup, a complete camera screen, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/camera). Every member, type,
and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/camera/generated/reference.md),
which is generated from the module's Rust spec.
