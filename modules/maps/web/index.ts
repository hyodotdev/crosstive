// The Maps module on the web: MapLibre GL JS over OpenStreetMap.

import {createElement, useEffect, useImperativeHandle, useRef, useState} from 'react';
import {moduleError, type WebView} from 'crosstive/src/web';

import type {
  MapCamera,
  MapDestination,
  MapMarker,
  MapPoint,
  MapViewEvents,
  MapViewHandle,
  MapViewProps,
} from '../src';
import {loadMapLibre} from './engine/load';
import type {LngLat, MapEvent, MapLibreMap, Point} from './engine/types';
import {isPlace, Overlays, type Shown} from './overlays';

export async function openDirections(to: MapDestination): Promise<void> {
  const {latitude, longitude, by} = to;
  if (!isPlace(to)) {
    throw moduleError('Maps', 'MapsError', 'invalid-input', {
      message: `There is no place at ${latitude}, ${longitude}.`,
    });
  }
  const address = new URL('https://www.google.com/maps/dir/?api=1');
  address.searchParams.set('destination', `${latitude},${longitude}`);
  if (by) {
    address.searchParams.set('travelmode', by);
  }
  window.open(address, '_blank', 'noopener');
}

type Props = Shown & Partial<MapViewEvents>;

export const MapView: WebView<MapViewProps, MapViewEvents, MapViewHandle> = ({ref, ...props}) => {
  const box = useRef<HTMLDivElement>(null);
  const [drawn, setDrawn] = useState<DrawnMap | null>(null);
  const latest = useRef<Props>(props);
  /** Commands from before the map was there. */
  const waiting = useRef<((map: DrawnMap) => void)[]>([]);

  useEffect(() => {
    latest.current = props;
    drawn?.show();
  });

  useEffect(() => {
    let current: DrawnMap | null = null;
    let isOver = false;
    loadMapLibre()
      .then((library) => {
        if (isOver || !box.current) {
          return;
        }
        current = new DrawnMap(library, box.current, latest);
        for (const run of waiting.current.splice(0)) {
          run(current);
        }
        setDrawn(current);
      })
      .catch((error: unknown) => {
        if (!isOver) {
          latest.current.onFailed?.({message: error instanceof Error ? error.message : String(error)});
        }
      });
    return () => {
      isOver = true;
      current?.close();
      setDrawn(null);
    };
  }, []);

  useImperativeHandle(ref, () => {
    const run = (command: (map: DrawnMap) => void) =>
      drawn ? command(drawn) : void waiting.current.push(command);
    return {
      moveTo: (camera, durationMs) => run((map) => map.moveTo(camera, durationMs)),
      showPoints: (points, padding, durationMs) =>
        run((map) => map.showPoints(points, padding, durationMs)),
    };
  }, [drawn]);

  return createElement('div', {ref: box, style: {position: 'relative', width: '100%', height: '100%'}});
};

/** One MapLibre map, from the moment it is on the page until it leaves it. */
class DrawnMap {
  private readonly map: MapLibreMap;
  private overlays: Overlays | null = null;
  private styleUrl = '';
  private isLoaded = false;
  private byUser = false;
  /** Commands from before the first style. */
  private readonly waiting: (() => void)[] = [];
  private readonly closing = new AbortController();

  /** The marker the user drags, and how far the pointer is from its place. */
  private dragged: {marker: MapMarker; from: MapMarker; grip: Point} | null = null;
  private hold: ReturnType<typeof setTimeout> | undefined;
  private touchedAt = -Infinity;
  /** The click that ends a drag or a long press is not a tap. */
  private skipsClick = false;

  private readonly night = matchMedia('(prefers-color-scheme: dark)');
  private permission: Promise<PermissionStatus | null> | undefined;
  private watch: number | null = null;
  private user: LngLat | null = null;

  constructor(
    library: Awaited<ReturnType<typeof loadMapLibre>>,
    container: HTMLElement,
    private readonly latest: {readonly current: Props},
  ) {
    const {initialCamera} = latest.current;
    this.styleUrl = this.wantedStyle();
    const map = new library.Map({
      container,
      style: this.styleUrl,
      attributionControl: false,
      maxPitch: 60,
      ...(initialCamera && isPlace(initialCamera) ? camera(initialCamera) : {center: [0, 0], zoom: 0}),
    });
    this.map = map;
    map.addControl(new library.AttributionControl({compact: false}), 'bottom-right');
    map.on('style.load', () => this.begin());
    map.setMissingStyleImageResolver((name) => this.overlays?.draw(name));
    map.on('error', ({error}) => {
      // Once the style is there, a tile that did not load is not the end of the map.
      if (!this.overlays) {
        this.props.onFailed?.({message: error?.message ?? 'The map did not load.'});
      }
    });
    map.on('movestart', ({originalEvent}) => (this.byUser = Boolean(originalEvent)));
    map.on('moveend', () => this.isLoaded && this.props.onMoved?.(this.region()));
    map.on('click', (event) => this.pressed(event));
    map.on('contextmenu', ({point, lngLat}) => {
      // A finger is held by the timer below, in every browser alike.
      if (performance.now() - this.touchedAt > 1000 && !this.overlays?.markerAt(point)) {
        this.props.onLongPressed?.(place(lngLat));
      }
    });
    map.on('mousedown', (event) => {
      this.skipsClick = false;
      if (this.grab(event.point)) {
        event.preventDefault();
      }
    });
    map.on('touchstart', (event) => this.touched(event));
    map.on('mousemove', ({point}) => (this.dragged ? this.drag(point) : this.point(point)));
    map.on('touchmove', ({point}) => {
      clearTimeout(this.hold);
      this.drag(point);
    });
    map.on('touchend', () => this.drop());
    map.on('touchcancel', () => {
      const dragged = this.release();
      if (dragged) {
        this.overlays?.drag(dragged.from);
      }
    });
    // The button may come up outside the map.
    addEventListener('mouseup', () => this.drop(), {signal: this.closing.signal});
    this.night.addEventListener('change', () => this.show(), {signal: this.closing.signal});
    this.show();
  }

  private get props(): Props {
    return this.latest.current;
  }

  close(): void {
    clearTimeout(this.hold);
    this.closing.abort();
    this.stopWatching();
    this.endOverlays();
    this.map.remove();
  }

  private endOverlays(): void {
    if (this.overlays) {
      this.overlays.isOver = true;
      this.overlays = null;
    }
  }

  private wantedStyle(): string {
    const {styleUrl, dark} = this.latest.current;
    const look = (dark ?? this.night.matches) ? 'dark' : 'liberty';
    return styleUrl ?? `https://tiles.openfreemap.org/styles/${look}`;
  }

  show(): void {
    const {map, props} = this;
    const {scrolls, zooms, rotates, tilts} = props;
    set(map.dragPan, scrolls);
    for (const gesture of [map.scrollZoom, map.boxZoom, map.doubleClickZoom]) {
      set(gesture, zooms);
    }
    set(map.dragRotate._mouseRotate, rotates);
    set(map.dragRotate._mousePitch, tilts);
    const touch = map.touchZoomRotate;
    if (rotates === false) {
      touch.disableRotation();
    } else {
      touch.enableRotation();
    }
    set(touch, zooms !== false || rotates !== false);
    if (zooms === false) {
      // The rest of it still turns the map.
      touch._touchZoom.disable();
      touch._tapDragZoom.disable();
    }
    set(map.touchPitch, tilts);
    // The arrow keys do all four.
    set(map.keyboard, ![scrolls, zooms, rotates, tilts].includes(false));

    const style = this.wantedStyle();
    if (style !== this.styleUrl) {
      this.styleUrl = style;
      this.endOverlays();
      map.setStyle(style, {diff: false});
    }
    this.overlays?.show(props);
    void this.showUser();
  }

  /** The map has a style: puts what the app shows on it. */
  private begin(): void {
    const {dark} = this.props;
    this.endOverlays();
    this.overlays = new Overlays(this.map, dark ?? this.night.matches);
    this.overlays.show(this.props);
    this.overlays.showUser(this.user);
    if (!this.isLoaded) {
      this.isLoaded = true;
      this.props.onLoaded?.();
    }
    for (const run of this.waiting.splice(0)) {
      run();
    }
  }

  // Where the user is.

  private async showUser(): Promise<void> {
    if (!this.props.showsUser) {
      this.stopWatching();
      return;
    }
    if (this.watch !== null || !('geolocation' in navigator)) {
      return;
    }
    // Watching without permission would ask for it.
    this.permission ??= navigator.permissions.query({name: 'geolocation'}).then(
      (status) => {
        status.addEventListener('change', () => void this.showUser(), {signal: this.closing.signal});
        return status;
      },
      () => null,
    );
    const permission = await this.permission;
    if (this.closing.signal.aborted || this.watch !== null || !this.props.showsUser) {
      return;
    }
    if (permission?.state !== 'granted') {
      return;
    }
    this.watch = navigator.geolocation.watchPosition(({coords}) => {
      this.user = [coords.longitude, coords.latitude];
      this.overlays?.showUser(this.user);
    });
  }

  private stopWatching(): void {
    if (this.watch !== null) {
      navigator.geolocation.clearWatch(this.watch);
      this.watch = null;
      this.user = null;
      this.overlays?.showUser(null);
    }
  }

  // Moving.

  moveTo(to: MapCamera, durationMs?: number | null): void {
    if (isPlace(to)) {
      this.whenLoaded(() => this.move(camera(to), durationMs));
    }
  }

  showPoints(points: readonly MapPoint[], padding?: number | null, durationMs?: number | null): void {
    this.whenLoaded(() => {
      const bounds = around(points.filter(isPlace));
      if (!bounds) {
        return;
      }
      const {clientWidth, clientHeight} = this.map.getCanvas();
      const fitted = this.map.cameraForBounds(bounds, {
        padding: Math.min(padding ?? 48, Math.min(clientWidth, clientHeight) / 3),
        // One point, or a few on one spot, show as much as zoom 16.
        maxZoom: 15,
      });
      if (fitted) {
        this.move(fitted, durationMs);
      }
    });
  }

  private whenLoaded(run: () => void): void {
    if (this.isLoaded) {
      run();
    } else {
      this.waiting.push(run);
    }
  }

  private move(to: Parameters<MapLibreMap['jumpTo']>[0], durationMs?: number | null): void {
    const duration = durationMs ?? 500;
    if (duration > 0) {
      this.map.easeTo({...to, duration});
    } else {
      this.map.jumpTo(to);
    }
  }

  private region() {
    const {map, byUser} = this;
    const {lng, lat} = map.getCenter();
    const bounds = map.getBounds();
    const [east, west] = [bounds.getEast(), bounds.getWest()];
    const isWhole = east - west >= 360;
    return {
      latitude: lat,
      longitude: wrap(lng),
      zoom: map.getZoom() + 1,
      heading: (map.getBearing() + 360) % 360,
      tilt: map.getPitch(),
      north: bounds.getNorth(),
      south: bounds.getSouth(),
      east: isWhole ? 180 : wrap(east),
      west: isWhole ? -180 : wrap(west),
      byUser,
    };
  }

  // Touches.

  private pressed({point, lngLat, originalEvent}: MapEvent): void {
    const {overlays, props} = this;
    // The second click of a double click zooms.
    if (this.skipsClick || !overlays || (originalEvent as MouseEvent | undefined)?.detail === 2) {
      return;
    }
    const marker = overlays.markerAt(point);
    if (marker) {
      props.onMarkerPressed?.({id: marker.id});
      return;
    }
    const group = overlays.groupAt(point);
    if (group) {
      void group.zoom().then((zoom) => {
        if (!this.closing.signal.aborted) {
          this.map.easeTo({center: group.middle, zoom: zoom + 0.5, duration: 500});
        }
      });
      return;
    }
    const id = overlays.shapeAt(point);
    if (id === null) {
      props.onPressed?.(place(lngLat));
    } else {
      props.onShapePressed?.({id});
    }
  }

  private touched({point, lngLat, originalEvent}: MapEvent): void {
    this.touchedAt = performance.now();
    this.skipsClick = false;
    clearTimeout(this.hold);
    if ((originalEvent as TouchEvent | undefined)?.touches.length !== 1) {
      return;
    }
    this.hold = setTimeout(() => {
      this.skipsClick = true;
      if (this.grab(point)) {
        this.map.dragPan.disable();
      } else if (!this.overlays?.markerAt(point)) {
        this.props.onLongPressed?.(place(lngLat));
      }
    }, 500);
  }

  /** Shows that the pointer is on something the user can click. */
  private point(point: Point): void {
    const {overlays} = this;
    const isOn = overlays?.markerAt(point) || overlays?.groupAt(point) || overlays?.shapeAt(point);
    this.map.getCanvas().style.cursor = isOn ? 'pointer' : '';
  }

  /** Whether there is a marker to drag at `point`. */
  private grab(point: Point): boolean {
    const marker = this.overlays?.markerAt(point);
    if (!marker?.draggable) {
      return false;
    }
    const at = this.map.project([marker.longitude, marker.latitude]);
    this.dragged = {marker, from: marker, grip: {x: at.x - point.x, y: at.y - point.y}};
    return true;
  }

  private drag(point: Point): void {
    if (this.dragged) {
      const {marker, grip} = this.dragged;
      this.skipsClick = true;
      const to = place(this.map.unproject([point.x + grip.x, point.y + grip.y]));
      this.dragged.marker = {...marker, ...to};
      this.overlays?.drag(this.dragged.marker);
    }
  }

  private drop(): void {
    const dragged = this.release();
    if (dragged && this.skipsClick) {
      const {id, latitude, longitude} = dragged.marker;
      this.props.onMarkerMoved?.({id, latitude, longitude});
    }
  }

  /** Ends the drag, and returns what it was. */
  private release() {
    clearTimeout(this.hold);
    const {dragged} = this;
    this.dragged = null;
    if (dragged) {
      set(this.map.dragPan, this.props.scrolls);
    }
    return dragged;
  }
}

function set(gesture: {enable(): void; disable(): void}, on: boolean | null | undefined): void {
  if (on === false) {
    gesture.disable();
  } else {
    gesture.enable();
  }
}

/** MapLibre's world at zoom 0 is 512 pixels wide, and the module's 256. */
const camera = ({latitude, longitude, zoom, heading, tilt}: MapCamera) => ({
  center: [longitude, latitude] satisfies LngLat as LngLat,
  zoom: Math.max(zoom - 1, 0),
  bearing: heading ?? 0,
  pitch: Math.min(Math.max(tilt ?? 0, 0), 60),
});

const place = ({lng, lat}: {lng: number; lat: number}): MapPoint => ({latitude: lat, longitude: wrap(lng)});

/** The longitude between -180 and 180. */
const wrap = (longitude: number): number =>
  longitude >= -180 && longitude <= 180 ? longitude : ((((longitude + 180) % 360) + 360) % 360) - 180;

/** The smallest box around the points, which may cross the date line. */
function around(points: readonly MapPoint[]): [LngLat, LngLat] | null {
  if (points.length === 0) {
    return null;
  }
  const sorted = points.map(({longitude}) => longitude).sort((one, other) => one - other);
  let [west = 0] = sorted;
  let east = sorted.at(-1) ?? 0;
  // The widest gap between two neighbors is outside the box.
  let widest = west + 360 - east;
  sorted.forEach((longitude, index) => {
    const before = sorted[index - 1] ?? longitude;
    if (longitude - before > widest) {
      widest = longitude - before;
      west = longitude;
      east = before + 360;
    }
  });
  const latitudes = points.map(({latitude}) => latitude);
  return [
    [west, Math.min(...latitudes)],
    [east, Math.max(...latitudes)],
  ];
}
