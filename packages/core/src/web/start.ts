// The web entry that `crosstive build web` writes calls `start`.

import {Files} from './files';
import {load, loadOnServer, type ModuleDefinition} from './modules';

/** What the Application module returns on the web. */
export interface ApplicationInfo {
  readonly id: string;
  readonly version: string;
  readonly build: string;
}

export interface WebApp {
  /** Names what the app stores in the browser. */
  readonly storage: string;
  /** From `crosstive.json`. */
  readonly application: ApplicationInfo;
  /** Every module the app uses, from `crosstive.json`. */
  readonly modules: readonly ModuleDefinition[];
  /** The URL of a module's `.wasm` asset. */
  wasmUrl(asset: unknown): string;
  /** Loads the app's code and renders it; runs once every module is ready. */
  run(): void;
}

let running: WebApp | null = null;

/** The app on this page, for a module's web implementation. */
export function runningApp(): WebApp {
  if (running === null) {
    throw new Error('The app has not started.');
  }
  return running;
}

/**
 * Loads every module and the app's stored files, then the app, so module
 * calls at an app module's top level work as they do on iOS and Android.
 */
export async function start(app: WebApp): Promise<void> {
  running = app;
  const files = new Files(app.storage);
  // Only Rust modules use files, and opening them can wait for another tab.
  if (app.modules.some((module) => module.kind === 'rust')) {
    await files.open();
  }
  await Promise.all(app.modules.map((module) => load(module, files, app.wasmUrl)));
  app.run();
}

/**
 * Stands in for `start` where a server renders the app's pages. There is no
 * device there, so every module member fails with a message that says so.
 */
export function startOnServer(modules: readonly ModuleDefinition[]): void {
  modules.forEach(loadOnServer);
}
