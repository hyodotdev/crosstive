// The WebViews module on the web: an `<iframe>`, which tells its app little
// about a page of another site.

import {createElement, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState} from 'react';
import type {Json} from 'crosstive';
import {moduleError, type WebView as View} from 'crosstive/src/web';

import type {WebPermission, WebViewEvents, WebViewHandle, WebViewProps} from '../src';
import {type FromPage, json, pageOf, portIn, type ToPage} from './page';
import {matches, siteOf} from './site';

/** Addresses that name no other app, so a page has no business opening them. */
const NOT_LINKS = ['javascript:', 'data:', 'blob:', 'about:', 'file:'];

export async function openLink(url: string): Promise<boolean> {
  if (!URL.canParse(url)) {
    throw moduleError('WebViews', 'WebViewsError', 'invalid-input', {message: `\`${url}\` is no address.`});
  }
  if (NOT_LINKS.includes(new URL(url).protocol)) {
    return false;
  }
  // With `noopener` the browser does not tell whether it opened.
  window.open(url, '_blank', 'noopener');
  return true;
}

const FEATURES: Readonly<Record<WebPermission, string>> = {
  camera: 'camera',
  microphone: 'microphone',
  location: 'geolocation',
};

type Props = Partial<WebViewProps> & Partial<WebViewEvents>;

export const WebView: View<WebViewProps, WebViewEvents, WebViewHandle> = ({ref, ...props}) => {
  const {url, html, baseUrl, script} = props;
  const frame = useRef<HTMLIFrameElement>(null);
  const latest = useRef<Props>(props);
  /** Commands from before the page was there. `null` once it is. */
  const waiting = useRef<(() => void)[] | null>([]);
  /** The way to the page from `html`. A page the user goes to from it does not get one. */
  const own = useRef<{readonly frame: MessageEventSource; readonly port: MessagePort} | null>(null);
  /** How often the app loaded the page again: a new frame each time. */
  const [turn, setTurn] = useState(0);

  // A new `script` is for the next page, not for this one.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const page = useMemo(() => (html == null ? undefined : pageOf(html, baseUrl, script)), [html, baseUrl, turn]);
  const source = page === undefined && siteOf(url) !== null ? url! : undefined;
  const isEmpty = page === undefined && source === undefined;

  useEffect(() => {
    latest.current = props;
  });

  // Commands are for the page the app asks for now.
  useLayoutEffect(() => {
    waiting.current ??= [];
  }, [source, page]);

  const flush = () => {
    const commands = waiting.current ?? [];
    waiting.current = null;
    commands.forEach((command) => command());
  };

  useEffect(() => {
    const hear = ({data}: MessageEvent<FromPage>) => {
      const {onMessageReceived, onSized} = latest.current;
      if (data.kind === 'loaded') {
        flush();
      } else if (data.kind === 'height') {
        onSized?.({height: data.value});
      } else if (mayTalk(latest.current, null)) {
        onMessageReceived?.({data: data.value as Json, origin: 'null'});
      }
    };
    const listen = ({source: sender, origin, data}: MessageEvent<unknown>) => {
      if (sender === null || sender !== frame.current?.contentWindow) {
        return;
      }
      if (latest.current.html == null) {
        if (mayTalk(latest.current, siteOf(origin))) {
          latest.current.onMessageReceived?.({data: json(data) as Json, origin});
        }
        return;
      }
      // Only the first page of a frame is the app's own.
      const port = own.current?.frame === sender ? null : portIn(data);
      if (port) {
        own.current = {frame: sender, port};
        port.onmessage = (event: MessageEvent<FromPage>) => {
          if (sender === frame.current?.contentWindow) {
            hear(event);
          }
        };
      }
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, []);

  useEffect(() => {
    if (isEmpty && url) {
      latest.current.onFailed?.({url, reason: 'failed', status: null, message: 'Not a web address'});
    }
  }, [isEmpty, url]);

  useImperativeHandle(ref, () => {
    const run = (command: () => void) => {
      if (waiting.current) {
        waiting.current.push(command);
      } else {
        command();
      }
    };
    const post = (data: ToPage) => {
      if (own.current?.frame === frame.current?.contentWindow) {
        own.current?.port.postMessage(data);
      }
    };
    return {
      reload: () => {
        waiting.current ??= [];
        setTurn((last) => last + 1);
      },
      stop: () => {},
      goBack: () => {},
      goForward: () => {},
      runScript: (value) =>
        run(() => {
          if (latest.current.html != null) {
            post({kind: 'run', value});
          }
        }),
      postMessage: (value) =>
        run(() => {
          if (latest.current.html == null) {
            targets(latest.current).forEach((target) => frame.current?.contentWindow?.postMessage(value, target));
          } else if (mayTalk(latest.current, null)) {
            post({kind: 'message', value});
          }
        }),
    };
  }, []);

  if (isEmpty) {
    return null;
  }
  const {allows, autoplays, scrolls, transparent, javaScript} = props;
  const features = ['fullscreen', ...(allows ?? []).map((permission) => FEATURES[permission])];
  return createElement('iframe', {
    key: `${turn} ${source ?? page}`,
    ref: frame,
    src: source,
    srcDoc: page,
    allow: [...features, ...(autoplays ? ['autoplay'] : [])].join('; '),
    sandbox: sandbox(page !== undefined, javaScript !== false),
    scrolling: scrolls === false ? 'no' : undefined,
    onLoad: () => {
      latest.current.onLoaded?.({url: source ?? ''});
      // A page from `html` says itself when it is there.
      if (page === undefined) {
        flush();
      }
    },
    style: {
      display: 'block',
      width: '100%',
      height: '100%',
      border: 0,
      background: transparent ? 'transparent' : 'white',
      // A browser paints a page with a color scheme of its own on a solid ground.
      colorScheme: html != null && /color-scheme[^;}>]*dark/.test(html) ? 'light dark' : 'light',
    },
  });
};

/** What the frame may do, or `undefined` for all a browser lets one do. */
function sandbox(isOwnPage: boolean, runsScripts: boolean): string | undefined {
  if (!isOwnPage && runsScripts) {
    return undefined;
  }
  return [
    'allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads',
    ...(runsScripts ? ['allow-scripts'] : []),
    // A page from `html` must not reach what this app keeps in the browser.
    ...(isOwnPage ? [] : ['allow-same-origin']),
  ].join(' ');
}

/** Whether the app exchanges messages with `site`, or with a page that has none. */
function mayTalk({url, html, baseUrl, messageOrigins}: Props, site: string | null): boolean {
  if (html != null) {
    // The frame has no site of its own here, so it counts as the one of `baseUrl`.
    return site === null && (messageOrigins == null || baseUrl == null || matches(siteOf(baseUrl) ?? '', messageOrigins));
  }
  return site !== null && (messageOrigins ? matches(site, messageOrigins) : site === siteOf(url));
}

/** The sites a message to a page from `url` goes to. The browser drops it when the page is of another. */
function targets(props: Props): string[] {
  const own = siteOf(props.url);
  const rules = props.messageOrigins ?? ['*'];
  if (props.messageOrigins?.includes('*')) {
    return ['*'];
  }
  const named = (props.messageOrigins ?? []).filter((rule) => !rule.includes('*'));
  return [...new Set([...(own !== null && matches(own, rules) ? [own] : []), ...named])];
}
