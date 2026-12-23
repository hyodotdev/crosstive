// What the module uses of MapLibre GL JS, as its own types describe it.

export type LngLat = [longitude: number, latitude: number];
export interface Point {
  x: number;
  y: number;
}

export interface Feature {
  type: 'Feature';
  geometry:
    | {type: 'Point'; coordinates: LngLat}
    | {type: 'LineString'; coordinates: LngLat[]}
    | {type: 'Polygon'; coordinates: LngLat[][]};
  properties: Record<string, string | number>;
}

interface Bounds {
  getNorth(): number;
  getSouth(): number;
  getEast(): number;
  getWest(): number;
}

interface Camera {
  center?: LngLat | {lng: number; lat: number};
  zoom?: number;
  bearing?: number;
  pitch?: number;
}

export interface MapEvent {
  point: Point;
  lngLat: {lng: number; lat: number};
  originalEvent?: Event;
  error?: Error;
  preventDefault(): void;
}

interface Switch {
  enable(): void;
  disable(): void;
}

interface GeoJsonSource {
  setData(data: {type: 'FeatureCollection'; features: Feature[]}): void;
  getClusterExpansionZoom(cluster: number): Promise<number>;
}

export interface MapLibreMap {
  dragPan: Switch;
  scrollZoom: Switch;
  boxZoom: Switch;
  doubleClickZoom: Switch;
  /** The mouse with the right button. MapLibre itself switches the two together. */
  dragRotate: {_mouseRotate: Switch; _mousePitch: Switch};
  touchZoomRotate: Switch & {
    enableRotation(): void;
    disableRotation(): void;
    _touchZoom: Switch;
    _tapDragZoom: Switch;
  };
  touchPitch: Switch;
  keyboard: Switch;
  on(event: string, listener: (event: MapEvent) => void): void;
  remove(): void;
  addControl(control: object, position: string): void;
  setStyle(url: string, options: {diff: boolean}): void;
  getStyle(): {layers: {id: string; type: string}[]};
  addSource(id: string, source: object): void;
  getSource(id: string): GeoJsonSource | undefined;
  removeSource(id: string): void;
  addLayer(layer: object, before?: string): void;
  getLayer(id: string): object | undefined;
  removeLayer(id: string): void;
  setMissingStyleImageResolver(resolve: (id: string) => void): void;
  addImage(id: string, image: ImageData, options: {pixelRatio: number}): void;
  hasImage(id: string): boolean;
  removeImage(id: string): void;
  queryRenderedFeatures(
    at: [number, number] | [[number, number], [number, number]],
    options: {layers: string[]},
  ): Feature[];
  project(place: LngLat): Point;
  unproject(point: [number, number]): {lng: number; lat: number};
  getCanvas(): HTMLCanvasElement;
  getCenter(): {lng: number; lat: number};
  getZoom(): number;
  getBearing(): number;
  getPitch(): number;
  getBounds(): Bounds;
  cameraForBounds(bounds: [LngLat, LngLat], options: object): Camera | undefined;
  easeTo(camera: Camera & {duration: number}): void;
  jumpTo(camera: Camera): void;
}

export interface MapLibre {
  Map: new (options: object) => MapLibreMap;
  AttributionControl: new (options: {compact?: boolean}) => object;
  setWorkerUrl(url: string): void;
}
