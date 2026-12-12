/** Only the web has an address bar; see `address.web.ts`. */
export function showInAddress(_sample: string | null) {}

/** Only a page can hold the app; see `address.web.ts`. */
export const onAsked = (_open: (sample: string) => void) => () => {};
