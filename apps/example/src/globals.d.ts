// Hermes and browsers provide TextEncoder; React Native's types do not declare it.
declare class TextEncoder {
  encode(input?: string): Uint8Array<ArrayBuffer>;
}

// Hermes and browsers provide atob; React Native's types do not declare it.
declare function atob(base64: string): string;

// What `address.web.ts` uses of the page; React Native's types have no DOM.
interface PageMessage {
  source: Window | null;
  data: { open?: string } | null;
}
interface Window {
  location: { origin: string; pathname: string };
  history: { replaceState(state: null, title: "", url: string): void };
  parent: Window;
  postMessage(message: object, origin: string): void;
  addEventListener(
    type: "message",
    listener: (event: PageMessage) => void,
  ): void;
  removeEventListener(
    type: "message",
    listener: (event: PageMessage) => void,
  ): void;
}
declare const window: Window;
