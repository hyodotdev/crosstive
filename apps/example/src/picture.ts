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

/** A QR code that says `crosstive`, and the UPC-A code `036000291452`. */
const QR =
  "iVBORw0KGgoAAAANSUhEUgAAAOgAAADoAQAAAADN0pXVAAAAtUlEQVR42u3YwRKAIAgE0P3/n6bJWESn8VwLHpryeQkFLdipobW19euKp427/CSrfPXRCVtBUe9u2EN8qqCopTFGXWPMIReE1OtXxOK11ulobE447WU66hEwL2iMhawyEJiD1tkX06hg3LO2FJdT+D7FMOy5r6bhaeaFNVczRgTCipTWowfbaldTixxfF4Cs5tO1f0hVUD9wcvILaHwzaiuvfsrezmZyitmbapqs9t/L1tZf6gUzvuYX68E5JwAAAABJRU5ErkJggg==";
const UPC_A =
  "iVBORw0KGgoAAAANSUhEUgAAAV8AAACuAQAAAAC5dzMkAAAAY0lEQVR42u3ZMQ2AMBRAwSYdvgkSbLBhCRQQDFQTUkhqoGMnQAEJO/fmc/DS/b0rwb/DZT7XI5cpbUe9YmxTLZFbjHsflqgt8t4rDMMwDMMwDMMwDMMwDMMwDMMwDHtt8Ct+ANeesUOIwAgvAAAAAElFTkSuQmCC";

/** The first half of a JPEG. */
const BROKEN =
  "/9j/2wBDAAg+Pkk+SVVVVVVVVWRdZGhoaGRkZGRoaGhwcHCDg4NwcHBoaHBwfHyDg4+Tj4eHg4eTk5ubm7q6srLZ2eD/////xABmAAEBAAMBAAAAAAAAAAAAAAAHBAYCBQMBAQAAAAAAAAAAAAAAAAAAAAAQAAEDAwMCBgMBAQEAAAAAAAECEQAhAxIxUUETIjOhYVJCFHKBMiNx8BEBAAAAAAAAAAAAAAAAAAAAAP/AABEIADAAMAMBEgACEgADEgD/2gAMAwEAAhEDEQA/AHckJDmgExy/4S/xMANfsWvemHZN3rAAHB0/EMzB6tABgC0lOQIbf/kA1LCUJCg6SblNyFUgA59RGOWQx3g4nwGb5JNKiqhR9xzABQ+xa96Ydg3esQQ=";

const bytesOf = (base64: string) =>
  Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));

/** The bytes of picture files, to write where a module reads them. */
export const pictureFiles = {
  broken: bytesOf(BROKEN),
  plain: bytesOf(WIDE),
  qr: bytesOf(QR),
  upcA: bytesOf(UPC_A),
};
