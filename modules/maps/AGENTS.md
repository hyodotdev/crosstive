# Maps Module Notes

Rules for every module are in
[`knowledge/internal/04-modules.md`](../../knowledge/internal/04-modules.md).
This file holds what is specific to Maps.

- **No key.** MapKit on iOS, and MapLibre with OpenFreeMap's tiles on Android and the
  web. Google Maps would need a key and a billing account from every app.
- **One zoom.** The spec counts as Google does, with a world 256 points wide at zoom 0. MapLibre's is 512 wide, so its zoom is one less; `ios/Zoom.swift` turns it
  into the distance of MapKit's camera.
- **MapLibre draws markers as pictures with their names** (`MarkerArtist.kt`,
  `web/artist.ts`), so they work in every style, whatever fonts it has. The two files
  draw the same: change both.
- **`Overlays`** owns the sources and layers of one style. A new style, such as for
  dark mode, starts with none, so it gets a new `Overlays`.
- **Android's native map lives while the view is on a window.** The view keeps the
  camera for the next one.
- **MapLibre throws for places off the globe**, and MapKit raises an exception, so
  every coordinate passes `isPlace` or `CLLocationCoordinate2DIsValid`.
- **The web engine** is packed by `web/engine/build.sh` into `web/maplibre*.txt`, which
  Metro serves as assets. Change the version and its integrity there.
