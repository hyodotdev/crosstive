// The Image view on the web: an `<img>` over a placeholder, and `prefetch` through the
// browser's cache. The browser decodes and caches pictures itself.

import {
  createElement,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import type { CSSProperties, ReactElement } from "react";
import type { WebView } from "crosstive/src/web";

import type {
  CachePolicy,
  ContentPosition,
  ImageEvents,
  ImageHandle,
  ImageOrigin,
  ImageProps,
  PrefetchOptions,
} from "../src";
import { blurhashPicture } from "./blurhash";

/**
 * Loads `sources` into the browser's cache. With headers the bytes are fetched, which needs
 * the server to allow the page's origin (CORS).
 */
export async function prefetch(
  sources: string[],
  options: PrefetchOptions,
): Promise<boolean> {
  const headers = options.headers ?? null;
  const policy = options.cachePolicy ?? "disk";
  const results = await Promise.all(
    sources.map(async (source) => {
      if (headers !== null && isRemote(source)) {
        try {
          const response = await fetch(source, {
            headers,
            cache: policy === "none" ? "no-store" : "default",
          });
          await response.arrayBuffer();
          return response.ok;
        } catch {
          return false;
        }
      }
      const picture = new window.Image();
      picture.src = source;
      return picture.decode().then(
        () => true,
        () => false,
      );
    }),
  );
  return results.every(Boolean);
}

/** One picture asked for, from the moment it is asked for until another replaces it. */
interface Entry {
  readonly id: number;
  readonly source: string;
  readonly recyclingKey: string | null;
  /** What the `<img>` loads: `source`, or the bytes fetched with headers. */
  readonly src: string | null;
  readonly loaded: boolean;
  /** Whether it fades in, which a picture from memory or one replacing another does not. */
  readonly fades: boolean;
  /** Own size in pixels, once loaded. */
  readonly width: number;
  readonly height: number;
  readonly animated: boolean;
}

let lastId = 0;

/** A picture loaded by the browser, shown over a placeholder or a BlurHash until it arrives. */
export const Image: WebView<ImageProps, ImageEvents, ImageHandle> = (props) => {
  const { ref, onLoadStarted, onProgressed, onLoaded, onFailed } = props;
  const source = props.source ?? null;
  const headers = props.headers ?? null;
  const fit = props.contentFit ?? "cover";
  const position = POSITIONS[props.contentPosition ?? "center"];
  const fade = props.transitionMs ?? 0;
  const recyclingKey = props.recyclingKey ?? null;
  const priority = props.priority ?? "normal";
  const policy: CachePolicy = props.cachePolicy ?? "disk";
  const tint = props.tintColor ?? null;
  const blur = props.blurRadius ?? 0;
  const description = props.description ?? null;

  const [entries, setEntries] = useState<readonly Entry[]>([]);
  const [stopped, setStopped] = useState(props.autoplays === false);
  const [placeholderSize, setPlaceholderSize] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const pictures = useRef(new Map<number, HTMLImageElement>());
  // Pictures the browser had decoded before the first paint.
  const fromMemory = useRef(new Set<number>());
  const current = useRef(0);
  const handlers = useRef({ onLoadStarted, onProgressed, onLoaded, onFailed });
  handlers.current = { onLoadStarted, onProgressed, onLoaded, onFailed };

  useImperativeHandle(
    ref,
    () => ({
      startAnimating: () => setStopped(false),
      stopAnimating: () => setStopped(true),
    }),
    [],
  );
  useEffect(() => setStopped(props.autoplays === false), [props.autoplays]);

  // A new request starts only when what decides the bytes changes.
  const headersKey =
    headers === null ? "" : JSON.stringify(Object.entries(headers).sort());
  useEffect(() => {
    if (source === null) {
      current.current = 0;
      setEntries([]);
      return undefined;
    }
    const id = (lastId += 1);
    current.current = id;
    handlers.current.onLoadStarted?.({ source });
    if (source === "") {
      // The browser would say nothing about it.
      setEntries([]);
      handlers.current.onFailed?.({
        source,
        message: "An empty text is not a URI",
      });
      return undefined;
    }
    const fetched = headers !== null && isRemote(source);
    const entry: Entry = {
      id,
      source,
      recyclingKey,
      src: fetched ? null : source,
      loaded: false,
      fades: false,
      width: 0,
      height: 0,
      animated: false,
    };
    setEntries((before) => {
      const shown = before.findLast((it) => it.loaded);
      const keep =
        shown !== undefined &&
        (shown.source === source || shown.recyclingKey === recyclingKey);
      return keep ? [shown, entry] : [entry];
    });
    // An answer that arrives after the next request or after unmount is dropped.
    const stop = (): void => {
      if (current.current === id) current.current = 0;
    };
    if (!fetched) return stop;

    const abort = new AbortController();
    fetchBytes(source, headers, policy, abort.signal, (bytes, total) => {
      if (current.current === id)
        handlers.current.onProgressed?.({ source, bytes, total });
    }).then(
      (blob) => {
        if (current.current !== id) return;
        const src = URL.createObjectURL(blob);
        setEntries((before) =>
          before.map((it) => (it.id === id ? { ...it, src } : it)),
        );
      },
      (error: unknown) => {
        if (abort.signal.aborted || current.current !== id) return;
        setEntries([]);
        handlers.current.onFailed?.({
          source,
          message: error instanceof Error ? error.message : String(error),
        });
      },
    );
    return () => {
      abort.abort();
      stop();
    };
    // The request depends on the headers' contents, not on the object that carries them.
  }, [source, headersKey, policy]);

  // Bytes fetched with headers are let go once no picture shows them, and so is what is known
  // of a picture that is gone.
  const blobs = useRef(new Set<string>());
  useEffect(() => {
    const live = new Set(
      entries.flatMap((it) => (it.src?.startsWith("blob:") ? [it.src] : [])),
    );
    for (const url of blobs.current)
      if (!live.has(url)) URL.revokeObjectURL(url);
    blobs.current = live;
    for (const id of fromMemory.current)
      if (!entries.some((it) => it.id === id)) fromMemory.current.delete(id);
  }, [entries]);
  useEffect(
    () => () => blobs.current.forEach((url) => URL.revokeObjectURL(url)),
    [],
  );

  const loaded = (id: number, picture: HTMLImageElement): void => {
    if (current.current !== id) return;
    const from: ImageOrigin = fromMemory.current.has(id)
      ? "memory"
      : origin(picture.currentSrc);
    const width = picture.naturalWidth;
    const height = picture.naturalHeight;
    const entrySource =
      entries.find((it) => it.id === id)?.source ?? source ?? "";
    isAnimated(picture.currentSrc).then((animated) => {
      if (current.current !== id) return;
      setEntries((before) => {
        const replacing = before.some((it) => it.id !== id && it.loaded);
        return before
          .filter((it) => it.id === id)
          .map((it) => ({
            ...it,
            loaded: true,
            fades: fade > 0 && from !== "memory" && !replacing,
            width,
            height,
            animated,
          }));
      });
      handlers.current.onLoaded?.({
        source: entrySource,
        width,
        height,
        from,
        animated,
      });
    });
  };

  const failed = (id: number, failedSource: string): void => {
    if (current.current !== id) return;
    setEntries([]);
    handlers.current.onFailed?.({
      source: failedSource,
      message: "The browser could not load or decode the picture",
    });
  };

  const top = entries.at(-1);
  const shown = entries.findLast((it) => it.loaded);
  const placeholder = props.placeholder ?? null;
  const hash = placeholder === null ? (props.blurhash ?? null) : null;
  // Nothing shows without a source, as on iOS and Android.
  const placeholderSrc =
    source === null
      ? null
      : (placeholder ?? (hash === null ? null : blurhashPicture(hash)));
  const transition = top?.fades ? `opacity ${fade}ms` : "none";
  const filter = blur > 0 ? `blur(${blur}px)` : undefined;
  const area = box.current;

  /** How a picture of `width` by `height` pixels fills the view, as a CSS size for a mask. */
  const maskSize = (width: number, height: number): string => {
    if (fit === "scale-down") {
      const fits =
        area === null ||
        (width <= area.clientWidth && height <= area.clientHeight);
      return fits ? "auto" : "contain";
    }
    return {
      cover: "cover",
      contain: "contain",
      fill: "100% 100%",
      none: "auto",
    }[fit];
  };

  /** A tinted picture: the color, shaped by the picture's opaque pixels. */
  const tinted = (
    src: string,
    size: string,
    style: CSSProperties,
  ): ReactElement =>
    createElement("div", {
      style: {
        ...FILL,
        ...style,
        backgroundColor: tint ?? undefined,
        maskImage: `url("${src.replaceAll('"', "%22")}")`,
        maskSize: size,
        maskPosition: position,
        maskRepeat: "no-repeat",
      },
    });

  const layers: ReactElement[] = [];
  if (placeholderSrc !== null) {
    const style: CSSProperties = {
      opacity: shown === undefined ? 1 : 0,
      transition,
    };
    if (tint !== null && placeholder !== null) {
      layers.push(
        createElement(
          "div",
          { key: "placeholder", style: { ...FILL, ...style } },
          [
            tinted(
              placeholderSrc,
              maskSize(
                placeholderSize?.width ?? 0,
                placeholderSize?.height ?? 0,
              ),
              {},
            ),
            createElement("img", {
              key: "size",
              src: placeholderSrc,
              alt: "",
              style: { visibility: "hidden" },
              onLoad: (event: { currentTarget: HTMLImageElement }) =>
                setPlaceholderSize({
                  width: event.currentTarget.naturalWidth,
                  height: event.currentTarget.naturalHeight,
                }),
            }),
          ],
        ),
      );
    } else {
      layers.push(
        createElement("img", {
          key: "placeholder",
          src: placeholderSrc,
          alt: "",
          decoding: "async",
          draggable: false,
          style: {
            ...FILL,
            ...style,
            objectFit: hash === null ? fit : "fill",
            objectPosition: position,
          },
        }),
      );
    }
  }

  for (const entry of entries) {
    if (entry.src === null) continue;
    const { id, src } = entry;
    const style: CSSProperties = {
      opacity: entry.loaded ? 1 : 0,
      transition: entry.fades ? `opacity ${fade}ms` : "none",
      filter,
    };
    const frozen = entry.loaded && entry.animated && stopped;
    const covered = frozen || (tint !== null && entry.loaded);
    layers.push(
      createElement("img", {
        key: id,
        // React calls this again on every render, with `null` first.
        ref: (picture: HTMLImageElement | null) => {
          if (picture === null) {
            pictures.current.delete(id);
            return;
          }
          pictures.current.set(id, picture);
          if (entry.loaded || !picture.complete || picture.naturalWidth === 0)
            return;
          // Decoded already: shown before the first paint, without waiting for its load event.
          fromMemory.current.add(id);
          setEntries((before) =>
            before.map((it) => (it.id === id ? { ...it, loaded: true } : it)),
          );
        },
        src,
        alt: "",
        decoding: "async",
        loading: priority === "low" ? "lazy" : "eager",
        fetchPriority: priority === "normal" ? "auto" : priority,
        draggable: false,
        onLoad: (event: { currentTarget: HTMLImageElement }) =>
          loaded(id, event.currentTarget),
        onError: () => failed(id, entry.source),
        style: {
          ...FILL,
          ...style,
          objectFit: fit,
          objectPosition: position,
          visibility: covered ? "hidden" : undefined,
        },
      }),
    );
    if (frozen) {
      layers.push(
        createElement("canvas", {
          key: `${id}-frame`,
          width: entry.width,
          height: entry.height,
          // Draws the frame on screen now; a canvas cannot be read back, so any origin works.
          ref: (canvas: HTMLCanvasElement | null) => {
            const picture = pictures.current.get(id);
            const context = canvas?.getContext("2d");
            if (
              picture === undefined ||
              context === null ||
              context === undefined
            )
              return;
            context.drawImage(picture, 0, 0);
            if (tint === null) return;
            context.globalCompositeOperation = "source-in";
            context.fillStyle = tint;
            context.fillRect(0, 0, entry.width, entry.height);
          },
          style: {
            ...FILL,
            ...style,
            objectFit: fit,
            objectPosition: position,
          },
        }),
      );
    } else if (covered) {
      layers.push(
        createElement(
          "div",
          { key: `${id}-tint` },
          tinted(src, maskSize(entry.width, entry.height), style),
        ),
      );
    }
  }

  return createElement(
    "div",
    {
      ref: box,
      role: description === null ? undefined : "img",
      "aria-label": description ?? undefined,
      // Crops a covering picture to the view; the corners are the container's.
      style: { ...FILL, overflow: "hidden", pointerEvents: "none" },
    },
    layers,
  );
};

const FILL: CSSProperties = {
  position: "absolute",
  top: 0,
  left: 0,
  width: "100%",
  height: "100%",
};

const POSITIONS: Readonly<Record<ContentPosition, string>> = {
  center: "center",
  top: "top",
  bottom: "bottom",
  left: "left",
  right: "right",
  "top-left": "left top",
  "top-right": "right top",
  "bottom-left": "left bottom",
  "bottom-right": "right bottom",
};

function isRemote(source: string): boolean {
  return /^https?:/i.test(source);
}

/** Fetches a picture's bytes with `headers`, reporting bytes as they arrive. */
async function fetchBytes(
  source: string,
  headers: Readonly<Record<string, string>>,
  policy: CachePolicy,
  signal: AbortSignal,
  progressed: (bytes: number, total: number | null) => void,
): Promise<Blob> {
  const response = await fetch(source, {
    headers,
    signal,
    cache: policy === "none" ? "no-store" : "default",
  });
  if (!response.ok) throw new Error(`The server answered ${response.status}`);
  const total = Number(response.headers.get("content-length")) || null;
  const reader = response.body?.getReader();
  if (reader === undefined) return response.blob();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    progressed(loaded, total);
  }
  return new Blob(chunks, { type: response.headers.get("content-type") ?? "" });
}

/** `disk` when the browser's resource timing says no bytes crossed the network. */
function origin(src: string): ImageOrigin {
  const timing = performance.getEntriesByName(src).at(-1) as
    PerformanceResourceTiming | undefined;
  // A server that does not allow timing reads (Timing-Allow-Origin) reports 0 bytes of body too.
  return timing !== undefined &&
    timing.transferSize === 0 &&
    timing.decodedBodySize > 0
    ? "disk"
    : "source";
}

/** Whether a GIF, WebP, APNG, or AVIF picture has more than one frame, where the browser can tell. */
async function isAnimated(src: string): Promise<boolean> {
  if (typeof ImageDecoder === "undefined") return false;
  // PNG is left out: few are animated, and reading every PNG again costs a request.
  const kind =
    /^data:image\/(gif|webp|apng|avif)[;,]/i.exec(src) ??
    /\.(gif|webp|apng|avif)(?:[?#]|$)/i.exec(src);
  if (kind === null && !src.startsWith("blob:")) return false;
  try {
    const response = await fetch(src, { cache: "force-cache" });
    const type = response.headers.get("content-type") ?? "";
    if (
      !response.ok ||
      response.body === null ||
      !(await ImageDecoder.isTypeSupported(type))
    )
      return false;
    const decoder = new ImageDecoder({ data: response.body, type });
    await decoder.tracks.ready;
    const animated = decoder.tracks.selectedTrack?.animated ?? false;
    decoder.close();
    return animated;
  } catch {
    return false;
  }
}
