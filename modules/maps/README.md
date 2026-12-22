# @crosstive/maps

Maps with markers, routes, and areas for React Native, without an API key. Implemented in Swift and Kotlin, and in TypeScript on the web.

**Works on:** iOS, Android, Web.

```tsx
import { MapView } from "@crosstive/maps";

export function Cafe() {
  return (
    <MapView
      style={{ height: 300 }}
      initialCamera={{ latitude: 37.5744, longitude: 126.9849, zoom: 15 }}
      markers={[
        {
          id: "cafe",
          title: "Our café",
          latitude: 37.5744,
          longitude: 126.9849,
        },
      ]}
    />
  );
}
```

iOS draws Apple Maps. Android and the web draw OpenStreetMap with
[MapLibre](https://maplibre.org).

## Install

```bash
npx crosstive add maps
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/maps). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/maps/generated/reference.md),
which is generated from the module's Rust spec.
