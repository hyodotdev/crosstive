let open: ((sample: string) => void) | null = null;
let wanted: string | null = null;

/** Only the web has an address bar; see `address.web.ts`. */
export function showInAddress(_sample: string | null) {}

/** Shows a sample from outside its screen, as when Siri opens the app for it. */
export function openSample(sample: string) {
  if (open) open(sample);
  else wanted = sample;
}

/** Calls `listener` with the samples of `openSample`, also one from before. */
export function onAsked(listener: (sample: string) => void) {
  open = listener;
  if (wanted) listener(wanted);
  wanted = null;
  return () => {
    open = null;
  };
}
