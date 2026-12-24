// A Motion Photo of an Android phone is a photo with a video behind it in one
// file. The XMP of the photo tells how long the video is.

/** The video in `photo`, or null when there is none. */
export async function videoOf(photo: Blob): Promise<Blob | null> {
  const bytes = new Uint8Array(await photo.arrayBuffer());
  // Every byte becomes one character, so places in the text are places in the file.
  const text = new TextDecoder('latin1').decode(bytes);
  const from = text.indexOf('<x:xmpmeta');
  const to = text.indexOf('</x:xmpmeta>', from);
  if (from < 0 || to < 0) return null;
  const xmp = new DOMParser().parseFromString(`${text.slice(from, to)}</x:xmpmeta>`, 'text/xml');
  const length = lengthIn(xmp);
  const start = bytes.length - (length ?? 0);
  // Every MP4 begins so. An app that edited the photo may have cut the video off.
  if (length === null || text.slice(start + 4, start + 8) !== 'ftyp') return null;
  return new Blob([bytes.slice(start)], {type: 'video/mp4'});
}

/** How far from the end of the file the video begins. */
function lengthIn(xmp: Document): number | null {
  let length: number | null = null;
  for (const element of xmp.querySelectorAll('*')) {
    const value = (name: string) =>
      [...element.attributes].find((one) => one.localName === name)?.value;
    // What phones wrote before the format had a list of its parts.
    const offset = value('MicroVideoOffset');
    if (offset !== undefined) return Number(offset);
    if (value('Semantic') === 'MotionPhoto' || length !== null) {
      length = (length ?? 0) + Number(value('Length') ?? 0) + Number(value('Padding') ?? 0);
    }
  }
  return length;
}
