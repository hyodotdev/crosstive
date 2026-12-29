// The WebBrowser module on the web: a new tab for `open`, a popup for `authenticate`.

import {moduleError} from 'crosstive/src/web';

import type {AuthOptions, BrowserOptions} from '../src';

/** Where a page of this app that a sign-in redirected to reports its URL. */
const CHANNEL = 'crosstive-web-browser';
/** The redirect URL of the sign-in that runs, for the copy of the app the popup loads. */
const PENDING = 'crosstive-web-browser:redirect';
const POLL_MS = 250;
/** How long the redirect page waits for the sign-in that opened it to answer. */
const ANSWER_MS = 1000;
const POPUP_WIDTH = 500;
const POPUP_HEIGHT = 650;

const error = (code: string, fields: Record<string, unknown> = {}) =>
  moduleError('WebBrowser', 'WebBrowserError', code, fields);

function parse(text: string): URL | null {
  try {
    return new URL(text);
  } catch {
    return null;
  }
}

function webUrl(text: string): URL | null {
  const url = parse(text);
  return url?.protocol === 'https:' || url?.protocol === 'http:' ? url : null;
}

/** Whether `text` is the redirect page, with any query. */
function isAt(text: string, redirect: URL): boolean {
  const url = parse(text);
  return url !== null && url.origin === redirect.origin && url.pathname === redirect.pathname;
}

let signingIn = false;

/**
 * Runs before the app in every page of it. In the popup a sign-in sent back
 * to this app, it hands the URL to the page that waits and closes the popup.
 */
export async function start(): Promise<void> {
  let pending: string | null = null;
  try {
    pending = localStorage.getItem(PENDING);
  } catch {
    return;
  }
  const redirect = pending === null ? null : parse(pending);
  if (redirect === null || !isAt(location.href, redirect)) {
    return;
  }
  const here = location.href;
  // The popup the sign-in opened, known by its name, hands the URL over and
  // closes at once, even when the waiting tab is suspended and answers later.
  if (window.name === CHANNEL) {
    const channel = new BroadcastChannel(CHANNEL);
    channel.postMessage({url: here});
    channel.close();
    window.close();
    return;
  }
  // A provider page that isolates itself clears the popup's name and opener, so
  // only an answer from the waiting page tells the popup from the app's own tab.
  const answered = await new Promise<boolean>((resolve) => {
    const channel = new BroadcastChannel(CHANNEL);
    const end = (received: boolean) => {
      clearTimeout(timer);
      channel.close();
      resolve(received);
    };
    const timer = setTimeout(() => end(false), ANSWER_MS);
    channel.onmessage = (event: MessageEvent<{received?: unknown}>) => {
      if (event.data?.received === here) {
        end(true);
      }
    };
    channel.postMessage({url: here});
  });
  if (answered) {
    window.close();
    return;
  }
  // No sign-in waits: the key outlived the page that set it.
  try {
    localStorage.removeItem(PENDING);
  } catch {
    // Storage went away; nothing to clear.
  }
}

const notWeb = (url: string) =>
  error('invalid-input', {message: `\`${url}\` is no \`https://\` or \`http://\` URL.`});

export async function open(url: string, _options: BrowserOptions): Promise<void> {
  const page = webUrl(url);
  if (page === null) {
    throw notWeb(url);
  }
  // With `noopener` the browser returns no window, blocked or not.
  const tab = window.open(page.href, '_blank');
  if (tab === null) {
    throw error('unavailable');
  }
  tab.opener = null;
}

export async function authenticate(url: string, redirectUrl: string, _options: AuthOptions): Promise<string | null> {
  const page = webUrl(url);
  const redirect = webUrl(redirectUrl);
  if (page === null) {
    throw notWeb(url);
  }
  // Only a page of this app can hand the redirect back.
  if (redirect === null || redirect.origin !== location.origin) {
    throw error('invalid-input', {message: `\`${redirectUrl}\` is no page of this app.`});
  }
  if (signingIn) {
    throw error('busy');
  }
  const left = Math.round(window.screenX + (window.outerWidth - POPUP_WIDTH) / 2);
  const top = Math.round(window.screenY + (window.outerHeight - POPUP_HEIGHT) / 2);
  const popup = window.open(
    page.href,
    CHANNEL,
    `popup,width=${POPUP_WIDTH},height=${POPUP_HEIGHT},left=${left},top=${top}`,
  );
  if (popup === null) {
    throw error('unavailable');
  }
  signingIn = true;
  try {
    localStorage.setItem(PENDING, redirect.href);
  } catch {
    // Without storage the popup is still read while it shows this origin.
  }
  return new Promise((resolve) => {
    const channel = new BroadcastChannel(CHANNEL);
    let closedTicks = 0;
    const finish = (returned: string | null) => {
      clearInterval(timer);
      channel.close();
      try {
        localStorage.removeItem(PENDING);
      } catch {
        // Nothing was stored.
      }
      signingIn = false;
      popup.close();
      resolve(returned);
    };
    channel.onmessage = (event: MessageEvent<{url?: unknown}>) => {
      const returned = event.data?.url;
      if (typeof returned === 'string' && isAt(returned, redirect)) {
        channel.postMessage({received: returned});
        finish(returned);
      }
    };
    const timer = setInterval(() => {
      let here: string | null = null;
      try {
        here = popup.location.href;
      } catch {
        // The popup shows another origin.
      }
      if (here !== null && isAt(here, redirect)) {
        finish(here);
        return;
      }
      // A sign-in page that isolates itself reports the popup closed while it is
      // still open, so only a closed popup and this page back in focus end it.
      closedTicks = popup.closed && document.hasFocus() ? closedTicks + 1 : 0;
      if (closedTicks > 1) {
        finish(null);
      }
    }, POLL_MS);
  });
}
