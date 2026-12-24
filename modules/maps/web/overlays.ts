// The markers and shapes of the app on a map.

import type {MapArea, MapCircle, MapMarker, MapPoint, MapViewProps} from '../src';
import {drawGroup, drawMarker, loadPicture, pixelRatio, RED, touches} from './artist';
import type {Feature, LngLat, MapLibreMap, Point} from './engine/types';

const AREAS = 'crosstive-areas';
const FILLS = 'crosstive-fills';
const EDGES = 'crosstive-edges';
const LINES = 'crosstive-lines';
const MARKERS = 'crosstive-markers';
const GROUPS = 'crosstive-groups';
const USER = 'crosstive-user';

/** What the names of the pictures begin with. */
const MARKER = 'crosstive-marker';
const GROUP = 'crosstive-group-';

const BLUE = '#007aff';
const LIGHT_BLUE = '#007aff33';
const EARTH_RADIUS = 6_371_008.8;

export type Shown = Partial<MapViewProps>;

/** What the app put on one style of a map. */
export class Overlays {
  private shown: Shown | null = null;
  private markers = new Map<string, MapMarker>();
  /** The marker of each picture the map draws, by the name of the picture. */
  private looks = new Map<string, MapMarker>();

  constructor(
    private readonly map: MapLibreMap,
    private readonly dark: boolean,
  ) {
    // Over all but the names on the map. Some styles draw a few names early.
    const {layers} = map.getStyle();
    const names = layers[layers.findLastIndex(({type}) => type !== 'symbol') + 1]?.id;
    const data = collection([]);
    map.addSource(AREAS, {type: 'geojson', data});
    map.addSource(LINES, {type: 'geojson', data});
    map.addSource(USER, {type: 'geojson', data});
    map.addLayer(
      {
        id: FILLS,
        type: 'fill',
        source: AREAS,
        layout: {'fill-sort-key': ['get', 'order']},
        paint: {'fill-color': ['get', 'color']},
      },
      names,
    );
    map.addLayer(line(EDGES, AREAS), names);
    map.addLayer(line(LINES, LINES), names);
    map.addLayer({
      id: USER,
      type: 'circle',
      source: USER,
      paint: {
        'circle-radius': 7,
        'circle-color': BLUE,
        'circle-stroke-width': 3,
        'circle-stroke-color': '#fff',
      },
    });
  }

  show(next: Shown): void {
    const old = this.shown;
    this.shown = next;
    if (old?.areas !== next.areas || old?.circles !== next.circles || !old) {
      this.set(AREAS, areas(next));
    }
    if (old?.lines !== next.lines || !old) {
      this.set(LINES, lines(next));
    }
    const regroups = !old || (old.groupsMarkers ?? false) !== (next.groupsMarkers ?? false);
    if (regroups) {
      this.addMarkers(next.groupsMarkers ?? false);
    }
    // A marker the user dragged stays until the app passes others.
    if (regroups || !same(old?.markers, next.markers)) {
      this.markers = new Map(
        (next.markers ?? []).filter(isPlace).map((marker) => [marker.id, marker]),
      );
      this.setMarkers();
    }
  }

  /** Shows the marker at its new place. */
  drag(marker: MapMarker): void {
    if (this.markers.has(marker.id)) {
      this.markers.set(marker.id, marker);
      this.setMarkers();
    }
  }

  showUser(place: LngLat | null): void {
    this.set(USER, place ? [feature({type: 'Point', coordinates: place}, {})] : []);
  }

  private addMarkers(cluster: boolean): void {
    const {map} = this;
    if (map.getSource(MARKERS)) {
      map.removeLayer(GROUPS);
      map.removeLayer(MARKERS);
      map.removeSource(MARKERS);
    }
    map.addSource(MARKERS, {
      type: 'geojson',
      data: collection([]),
      cluster,
      clusterRadius: 48,
      // A group has the color of its first marker.
      clusterProperties: {color: [['coalesce', ['accumulated'], ['get', 'color']], ['get', 'color']]},
    });
    const isGroup = ['has', 'point_count'];
    map.addLayer(symbols(MARKERS, ['get', 'look'], ['!', isGroup]));
    map.addLayer(symbols(GROUPS, ['concat', GROUP, ['get', 'color'], ' ', ['get', 'point_count']], isGroup));
  }

  private setMarkers(): void {
    const markers = [...this.markers.values()];
    this.looks = new Map(markers.map((marker) => [look(marker), marker]));
    this.set(
      MARKERS,
      markers.map((marker) =>
        feature(
          {type: 'Point', coordinates: [marker.longitude, marker.latitude]},
          {id: marker.id, look: look(marker), color: hex(marker.color, RED)},
        ),
      ),
    );
  }

  /** The map needs the picture `name` for the first time. */
  draw(name: string): void {
    const {map} = this;
    const options = {pixelRatio: pixelRatio()};
    if (name.startsWith(GROUP)) {
      const [, color = RED, count = ''] = /^(#.{6,8}) (\d+)$/.exec(name.slice(GROUP.length)) ?? [];
      map.addImage(name, drawGroup(count, color), options);
      return;
    }
    const marker = this.looks.get(name);
    if (!marker) {
      return;
    }
    map.addImage(name, drawMarker(marker, this.dark), options);
    if (marker.imageUri) {
      void this.addPicture(name, marker, marker.imageUri);
    }
  }

  private async addPicture(name: string, marker: MapMarker, uri: string): Promise<void> {
    const {map} = this;
    const picture = await loadPicture(uri);
    // The map may have another style, or be gone, by now.
    if (picture && !this.isOver && map.hasImage(name)) {
      map.removeImage(name);
      map.addImage(name, drawMarker(marker, this.dark, picture), {pixelRatio: pixelRatio()});
    }
  }

  /** Whether the style, or the map, is gone. */
  isOver = false;

  /** The marker a finger at `point` touches. */
  markerAt(point: Point): MapMarker | null {
    let nearest: MapMarker | null = null;
    let least = Infinity;
    for (const {properties} of this.touched(point, 24, MARKERS)) {
      const marker = this.markers.get(String(properties.id));
      if (marker) {
        const at = this.map.project([marker.longitude, marker.latitude]);
        const [x, y] = [point.x - at.x, point.y - at.y];
        if (touches(marker, x, y) && Math.hypot(x, y) < least) {
          least = Math.hypot(x, y);
          nearest = marker;
        }
      }
    }
    return nearest;
  }

  /** The group a finger at `point` touches. */
  groupAt(point: Point): {middle: LngLat; zoom(): Promise<number>} | null {
    const [group] = this.touched(point, 0, GROUPS);
    if (group?.geometry.type !== 'Point') {
      return null;
    }
    const cluster = Number(group.properties.cluster_id);
    return {
      middle: group.geometry.coordinates,
      zoom: async () => (await this.map.getSource(MARKERS)?.getClusterExpansionZoom(cluster)) ?? 0,
    };
  }

  /** The id of the shape a finger at `point` touches, the one on top. */
  shapeAt(point: Point): string | null {
    // A finger is wider than most lines.
    const lines = this.touched(point, 12, LINES);
    const found = lines.length > 0 ? lines : this.touched(point, 0, FILLS);
    const [top] = found.sort((one, other) => Number(other.properties.order) - Number(one.properties.order));
    return top ? String(top.properties.id) : null;
  }

  private touched({x, y}: Point, reach: number, layer: string): Feature[] {
    const {map} = this;
    if (!map.getLayer(layer)) {
      return [];
    }
    return map.queryRenderedFeatures(
      [
        [x - reach, y - reach],
        [x + reach, y + reach],
      ],
      {layers: [layer]},
    );
  }

  private set(source: string, features: Feature[]): void {
    this.map.getSource(source)?.setData(collection(features));
  }
}

const collection = (features: Feature[]) => ({type: 'FeatureCollection' as const, features});

const feature = (geometry: Feature['geometry'], properties: Feature['properties']): Feature => ({
  type: 'Feature',
  geometry,
  properties,
});

const line = (id: string, source: string) => ({
  id,
  type: 'line',
  source,
  layout: {'line-cap': 'round', 'line-join': 'round', 'line-sort-key': ['get', 'order']},
  paint: {'line-color': ['get', 'edge'], 'line-width': ['get', 'width']},
});

const symbols = (id: string, picture: unknown, filter: unknown) => ({
  id,
  type: 'symbol',
  source: MARKERS,
  filter,
  layout: {'icon-image': picture, 'icon-allow-overlap': true, 'icon-ignore-placement': true},
});

/** The name of the marker's picture; markers that look the same share one. */
const look = ({color, imageUri, imageWidth, title}: MapMarker): string =>
  JSON.stringify([MARKER, color ?? null, imageUri ?? null, imageWidth ?? null, title ?? null]);

/** Whether two lists have the same markers; an app often passes a new list on every render. */
const same = (one: unknown, other: unknown): boolean =>
  one === other || JSON.stringify(one ?? []) === JSON.stringify(other ?? []);

function lines(shown: Shown): Feature[] {
  return (shown.lines ?? []).map(({id, points, color, width}, order) =>
    feature(
      {type: 'LineString', coordinates: points.filter(isPlace).map(place)},
      {id, order, edge: hex(color, BLUE), width: width ?? 4},
    ),
  );
}

function areas(shown: Shown): Feature[] {
  const shapes: {shape: MapArea | MapCircle; ring: LngLat[]}[] = [
    ...(shown.areas ?? []).map((shape) => ({shape, ring: shape.points.filter(isPlace).map(place)})),
    ...(shown.circles ?? []).filter(isPlace).map((shape) => ({shape, ring: outline(shape)})),
  ];
  return shapes.map(({shape: {id, color, edgeColor, edgeWidth}, ring}, order) => {
    const width = edgeWidth ?? 2;
    return feature(
      {type: 'Polygon', coordinates: [[...ring, ...ring.slice(0, 1)]]},
      {
        id,
        order,
        color: hex(color, LIGHT_BLUE),
        // A line without a width would still be a pixel wide.
        edge: width > 0 ? hex(edgeColor, BLUE) : '#00000000',
        width,
      },
    );
  });
}

/** Whether there is such a place on the globe; MapLibre throws for others. */
export const isPlace = ({latitude, longitude}: MapPoint): boolean =>
  Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;

const place = ({latitude, longitude}: MapPoint): LngLat => [longitude, latitude];

/** The points around a circle on the globe. */
function outline({latitude, longitude, radius}: MapCircle): LngLat[] {
  const radians = Math.PI / 180;
  const middle = latitude * radians;
  const reach = radius / EARTH_RADIUS;
  return Array.from({length: 96}, (_, step) => {
    const angle = (2 * Math.PI * step) / 96;
    const at = Math.asin(
      Math.sin(middle) * Math.cos(reach) + Math.cos(middle) * Math.sin(reach) * Math.cos(angle),
    );
    const east = Math.atan2(
      Math.sin(angle) * Math.sin(reach) * Math.cos(middle),
      Math.cos(reach) - Math.sin(middle) * Math.sin(at),
    );
    return [longitude + east / radians, at / radians];
  });
}

/** The color, or `fallback` for what is not `#RRGGBB` or `#RRGGBBAA`. */
const hex = (color: string | null | undefined, fallback: string): string =>
  color && /^#([\da-f]{6}|[\da-f]{8})$/i.test(color) ? color : fallback;
