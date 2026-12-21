/** An 8 by 4 and a 6 by 10 PNG of one color each, as base64. */
const WIDE =
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAECAIAAAA8r+mnAAAAEUlEQVR42mNYYcOLFTFQTwIA9k8eIWYK5DQAAAAASUVORK5CYII=";
const TALL =
  "iVBORw0KGgoAAAANSUhEUgAAAAYAAAAKCAIAAAAYbLhkAAAAEUlEQVR42mPgtVmBhhiGjhAA05o4fS2NYlcAAAAASUVORK5CYII=";

/** `data:` URIs of two small pictures and their pixel sizes. */
export const pictures = {
  wide: { source: `data:image/png;base64,${WIDE}`, width: 8, height: 4 },
  tall: { source: `data:image/png;base64,${TALL}`, width: 6, height: 10 },
};

/** The bytes of the wide picture, to write as a file. */
export function pictureBytes(): Uint8Array {
  return Uint8Array.from(atob(WIDE), (char) => char.charCodeAt(0));
}
