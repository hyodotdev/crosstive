/**
 * Names the open sample in the page's address, so a reload returns to it, and
 * tells the documentation's playground, which shows that sample's source.
 */
export function showInAddress(sample: string | null) {
  const { origin, pathname } = window.location;
  window.history.replaceState(
    null,
    "",
    sample === null ? pathname : `${pathname}?sample=${sample}`,
  );
  if (window.parent !== window) {
    window.parent.postMessage({ sample }, origin);
  }
}

/** Only the system of a phone opens the app for a sample; see `address.ts`. */
export function openSample(_sample: string) {}

/** Calls `open` with the sample that the documentation's playground asks for. */
export function onAsked(open: (sample: string) => void) {
  const listener = (event: PageMessage) => {
    if (event.source === window.parent && event.data?.open) {
      open(event.data.open);
    }
  };
  window.addEventListener("message", listener);
  return () => window.removeEventListener("message", listener);
}
