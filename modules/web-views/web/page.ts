// A page from `html`: what it and the view say to each other.

/** What the view's script in the page sends, and what it takes. */
export type Own =
  | {readonly kind: 'message'; readonly value: unknown}
  | {readonly kind: 'height'; readonly value: number}
  | {readonly kind: 'run'; readonly value: string};

export const isOwn = (data: unknown): data is {readonly crosstive: Own} =>
  typeof data === 'object' && data !== null && 'crosstive' in data;

/** The value as JSON holds it. */
export function json(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value) ?? 'null');
}

// Runs in the page, which is why it uses nothing from here.
const BRIDGE = `(() => {
  const app = window.parent;
  const post = (kind, value) => app.postMessage({crosstive: {kind, value}}, '*');
  Object.defineProperty(window, 'crosstive', {
    value: Object.freeze({
      postMessage: (value) => post('message', JSON.parse(JSON.stringify(value) ?? 'null')),
    }),
  });
  addEventListener('message', (event) => {
    if (event.source !== app || event.data?.crosstive?.kind !== 'run') return;
    event.stopImmediatePropagation();
    const script = document.createElement('script');
    script.text = event.data.crosstive.value;
    document.documentElement.appendChild(script).remove();
  });
  let last = -1;
  const measure = () => {
    const height = Math.ceil(document.documentElement.getBoundingClientRect().height);
    if (height !== last) post('height', (last = height));
  };
  addEventListener('DOMContentLoaded', () => {
    new ResizeObserver(measure).observe(document.documentElement);
    measure();
  });
})();`;

/** `html` with the view's script and the app's before everything in it. */
export function pageOf(html: string, baseUrl?: string | null, script?: string | null): string {
  const [doctype = ''] = /^\s*<!doctype[^>]*>/i.exec(html) ?? [];
  const own = script == null ? '' : `(() => {\n${script}\n})();`;
  const base = baseUrl == null ? '' : `<base href="${baseUrl.replaceAll('"', '%22')}">`;
  return `${doctype}<script>${BRIDGE}${escape(own)}</script>${base}${html.slice(doctype.length)}`;
}

/** A script cannot hold what ends one. */
const escape = (script: string) => script.replace(/<(?=\/script|!--)/gi, '\\x3C');
