---
title: Maps
description: Maps with markers, routes, and areas, without an API key. Apple Maps on iOS, and OpenStreetMap on Android and the web.
generated: api maps
---

```bash
npx crosstive add maps
```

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

A map needs a size in its `style`. `zoom` is `1` for the world, `10` for a city,
`15` for streets, and `20` for a building, on every platform.

## Setup

None. No platform needs a key or an account:

- **iOS** draws Apple Maps with MapKit.
- **Android and the web** draw [OpenStreetMap](https://www.openstreetmap.org/copyright)
  with [MapLibre](https://maplibre.org), from the public servers of
  [OpenFreeMap](https://openfreemap.org). They are free, also for commercial apps,
  under [their terms](https://openfreemap.org/tos/), and come without a guarantee;
  an app that must not depend on them sets a [style of its own](#the-look). The map names its sources in the corner, which
  their license asks for: keep that corner visible.

MapLibre adds about 5 MB to the download of an Android app. On the web it loads
with the first map.

## Markers

A marker is a pin in the `color` you set, or a picture. `onMarkerPressed` gets its
`id`:

```tsx
import { MapView } from "@crosstive/maps";

const shops = [
  { id: "1", title: "Center", latitude: 37.5663, longitude: 126.9779 },
  { id: "2", title: "Market", latitude: 37.5701, longitude: 126.9996 },
];

export function Shops({ open }: { open: (id: string) => void }) {
  return (
    <MapView
      style={{ flex: 1 }}
      initialCamera={{ latitude: 37.568, longitude: 126.988, zoom: 13 }}
      markers={shops.map((shop) => ({ ...shop, color: "#5856d6" }))}
      groupsMarkers
      onMarkerPressed={({ id }) => open(id)}
    />
  );
}
```

- **Many markers**: `groupsMarkers` turns markers that would overlap into one with
  their number. A tap on it moves closer.
- **A picture**: `imageUri` takes an `https://` or `file://` URI, or
  `Image.resolveAssetSource(require("./pin.png")).uri` for a picture of the app.
  On the web, a picture from another site needs that site's `Access-Control-Allow-Origin`.
- **Details of a marker**: show them in your own view under or over the map, as
  the example in the [playground](/playground) does. The map draws the markers, so
  screen readers on Android and the web do not find them: list the places in your
  app too.

A marker with `draggable` moves after a long press, or with the mouse. Keep its new
place in your state:

```tsx
import { type MapPoint, MapView } from "@crosstive/maps";
import { useState } from "react";

export function PickPlace({ start }: { start: MapPoint }) {
  const [place, setPlace] = useState(start);

  return (
    <MapView
      style={{ height: 300 }}
      initialCamera={{ ...start, zoom: 16 }}
      markers={[
        { ...place, id: "home", title: "Deliver here", draggable: true },
      ]}
      onMarkerMoved={setPlace}
      onLongPressed={setPlace}
    />
  );
}
```

## Lines, areas, and circles

Colors are `#RRGGBB`, or `#RRGGBBAA` to let the map show through. A circle's
`radius` is in meters:

```tsx
import { type MapPoint, MapView } from "@crosstive/maps";

export function Route({ way }: { way: MapPoint[] }) {
  const [start] = way;
  if (!start) return null;

  return (
    <MapView
      style={{ height: 300 }}
      initialCamera={{ ...start, zoom: 14 }}
      lines={[{ id: "way", points: way, color: "#0a84ff", width: 5 }]}
      circles={[{ ...start, id: "start", radius: 200, color: "#34c75933" }]}
      onShapePressed={({ id }) => console.log("Tapped", id)}
    />
  );
}
```

## Move the map

`initialCamera` counts once. After that, call `moveTo` or `showPoints` on the
view's `ref`. `onMoved` tells what the map shows once it rests, and whether the user
moved it, which is the time to load the places there:

```tsx
import {
  type MapPoint,
  type MapRegion,
  MapView,
  type MapViewHandle,
} from "@crosstive/maps";
import { useRef } from "react";
import { Button, View } from "react-native";

export function Search({
  results,
  search,
}: {
  results: (MapPoint & { id: string })[];
  search: (region: MapRegion) => void;
}) {
  const map = useRef<MapViewHandle>(null);

  return (
    <View style={{ flex: 1 }}>
      <MapView
        ref={map}
        style={{ flex: 1 }}
        markers={results}
        onMoved={(region) => region.byUser && search(region)}
      />
      <Button
        title="Show all"
        onPress={() => map.current?.showPoints(results)}
      />
    </View>
  );
}
```

`scrolls`, `zooms`, `rotates`, and `tilts` turn the user's gestures off, such as for
a small map in a list.

## Where the user is

`showsUser` draws the user's position once the app may read it. The map does not
ask: do that with [Location](/modules/location), whose page also has the texts the
stores want.

```tsx
import { Location } from "@crosstive/location";
import { MapView, type MapViewHandle } from "@crosstive/maps";
import { useRef } from "react";
import { Button, View } from "react-native";

export function NearMe() {
  const map = useRef<MapViewHandle>(null);

  const find = async () => {
    if ((await Location.requestPermission()) !== "granted") return;
    const { latitude, longitude } = await Location.current();
    map.current?.moveTo({ latitude, longitude, zoom: 16 });
  };

  return (
    <View style={{ flex: 1 }}>
      <MapView ref={map} style={{ flex: 1 }} showsUser />
      <Button title="Find me" onPress={find} />
    </View>
  );
}
```

```bash
npx crosstive add location
```

## The look

The map follows the light or dark appearance of the system; `dark` sets it.

- **iOS**: `kindIOS` chooses `standard`, `muted`, `satellite`, or `hybrid`.
- **Android and the web**: `styleUrl` takes the address of any
  [MapLibre style](https://maplibre.org/maplibre-style-spec/), such as one from
  your own server or a map provider.

## Without a network

On Android and the web, `onFailed` tells that the look could not be loaded, such as
without a network, also when `dark` or `styleUrl` changed later. Your markers and
shapes come once a look is loaded. To try again, give the view a new `key`:

```tsx
import { type MapMarker, MapView } from "@crosstive/maps";
import { useState } from "react";
import { Button, View } from "react-native";

export function Shops({ markers }: { markers: MapMarker[] }) {
  const [failed, setFailed] = useState(false);
  const [turn, setTurn] = useState(0);

  const retry = () => {
    setFailed(false);
    setTurn(turn + 1);
  };

  return (
    <View style={{ flex: 1 }}>
      {failed && <Button title="Load the map again" onPress={retry} />}
      <MapView
        key={turn}
        style={{ flex: 1 }}
        markers={markers}
        onLoaded={() => setFailed(false)}
        onFailed={() => setFailed(true)}
      />
    </View>
  );
}
```

iOS sends no `onFailed`: the system loads the map again by itself.

## Directions

`Maps.openDirections` shows the way to a place in Apple Maps on iOS, and in Google
Maps elsewhere:

```ts
import { Maps, MapsError } from "@crosstive/maps";

export async function goToCafe() {
  try {
    await Maps.openDirections({
      latitude: 37.5744,
      longitude: 126.9849,
      name: "Our café",
      by: "walking",
    });
  } catch (error) {
    if (!(error instanceof MapsError)) throw error;
    console.log("No app here shows the way.");
  }
}
```

On the web, call it from a press, or the browser blocks the new tab.
