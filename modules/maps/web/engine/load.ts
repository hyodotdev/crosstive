// Loads MapLibre with the first map.

import {runningApp} from 'crosstive/src/web';

import type {MapLibre} from './types';

/** The part of MapLibre's stylesheet a map without its buttons and popups needs. */
const STYLES = `
.maplibregl-canary { background-color: salmon }
.maplibregl-map { overflow: hidden; -webkit-tap-highlight-color: transparent }
.maplibregl-canvas { position: absolute; left: 0; top: 0; outline-offset: -2px }
.maplibregl-canvas-container.maplibregl-interactive { cursor: grab; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none }
.maplibregl-canvas-container.maplibregl-interactive:active { cursor: grabbing }
.maplibregl-canvas-container.maplibregl-touch-zoom-rotate, .maplibregl-canvas-container.maplibregl-touch-zoom-rotate .maplibregl-canvas { touch-action: pan-x pan-y }
.maplibregl-canvas-container.maplibregl-touch-drag-pan, .maplibregl-canvas-container.maplibregl-touch-drag-pan .maplibregl-canvas { touch-action: pinch-zoom }
.maplibregl-canvas-container.maplibregl-touch-zoom-rotate.maplibregl-touch-drag-pan, .maplibregl-canvas-container.maplibregl-touch-zoom-rotate.maplibregl-touch-drag-pan .maplibregl-canvas { touch-action: none }
.maplibregl-boxzoom { position: absolute; top: 0; left: 0; width: 0; height: 0; border: 2px dotted #202020; background: #fff; opacity: 0.5 }
.maplibregl-ctrl-bottom-right { position: absolute; right: 0; bottom: 0; z-index: 2; pointer-events: none }
.maplibregl-ctrl-attrib { pointer-events: auto; padding: 0 5px; font: 10px/16px system-ui, sans-serif; color: rgb(0 0 0 / 0.75); background: rgb(255 255 255 / 0.6) }
.maplibregl-ctrl-attrib a { color: inherit; text-decoration: none }
.maplibregl-ctrl-attrib a:hover { text-decoration: underline }
.maplibregl-ctrl-attrib-button { display: none }
`;

let loading: Promise<MapLibre> | null = null;

/** MapLibre, loaded once. A load that failed starts again with the next map. */
export function loadMapLibre(): Promise<MapLibre> {
  loading ??= load().catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}

async function load(): Promise<MapLibre> {
  const [engine, worker] = await Promise.all([
    scriptUrl(require('../maplibre.txt')),
    scriptUrl(require('../maplibre-worker.txt')),
  ]);
  await new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = engine;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('The browser did not run a script from a `blob:` URL.'));
    document.head.append(script);
  });
  const sheet = document.createElement('style');
  sheet.textContent = STYLES;
  document.head.append(sheet);
  const {crosstiveMapLibre: library} = globalThis as unknown as {crosstiveMapLibre: MapLibre};
  library.setWorkerUrl(worker);
  return library;
}

/** A URL the browser runs as a script, whatever type the server gives the asset. */
async function scriptUrl(asset: unknown): Promise<string> {
  const answer = await fetch(runningApp().wasmUrl(asset));
  if (!answer.ok) {
    throw new Error(`The map library did not load: HTTP ${answer.status}.`);
  }
  return URL.createObjectURL(new Blob([await answer.text()], {type: 'text/javascript'}));
}
