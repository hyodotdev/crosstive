// A page from `html`: what it and the view say to each other.

/** What the view's script in the page sends. */
export type FromPage =
  | {readonly kind: 'message'; readonly value: unknown}
  | {readonly kind: 'height'; readonly value: number}
  | {readonly kind: 'loaded'};

/** What the view sends to its script in the page. */
export type ToPage = {readonly kind: 'message'; readonly value: unknown} | {readonly kind: 'run'; readonly value: string};

/** The port to the page, which its script sends before anything else. It ends with the page. */
export const portIn = (data: unknown): MessagePort | null =>
  typeof data === 'object' && data !== null && 'crosstive' in data && data.crosstive instanceof MessagePort
    ? data.crosstive
    : null;

/** The value as JSON holds it. */
export function json(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value) ?? 'null');
}

// Runs in the page, which is why it uses nothing from here.
const BRIDGE = `(() => {
  const {port1: port, port2} = new MessageChannel();
  window.parent.postMessage({crosstive: port2}, '*', [port2]);
  const post = (kind, value) => port.postMessage({kind, value});
  Object.defineProperty(window, 'crosstive', {
    value: Object.freeze({
      postMessage: (value) => post('message', JSON.parse(JSON.stringify(value) ?? 'null')),
    }),
  });
  port.onmessage = ({data: {kind, value}}) => {
    if (kind === 'message') return window.dispatchEvent(new MessageEvent('message', {data: value}));
    const script = document.createElement('script');
    script.text = value;
    document.documentElement.appendChild(script).remove();
  };
  addEventListener('load', () => post('loaded'));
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
