// Libraries a module keeps as text assets, which load when it first needs them.

import {runningApp} from './start';

export async function assetText(asset: unknown): Promise<string> {
  const answer = await fetch(runningApp().wasmUrl(asset));
  if (!answer.ok) {
    throw new Error(`A library of the app did not load: HTTP ${answer.status}.`);
  }
  return answer.text();
}

/** A URL the browser runs as a script, whatever type the server gives the asset. */
export async function scriptUrl(asset: unknown): Promise<string> {
  return URL.createObjectURL(new Blob([await assetText(asset)], {type: 'text/javascript'}));
}

/** Runs the asset as a plain script of the page. */
export async function runScript(asset: unknown): Promise<void> {
  const url = await scriptUrl(asset);
  await new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = url;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('The browser did not run a script from a `blob:` URL.'));
    document.head.append(script);
  });
  URL.revokeObjectURL(url);
}
