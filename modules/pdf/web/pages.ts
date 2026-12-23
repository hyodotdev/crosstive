// The pages of an open file, below each other in a box that scrolls. Only the
// ones near the screen are drawn.

import type {PdfViewEvents, PdfViewProps} from '../src';
import type {PdfDocument, PdfJs, PdfPage} from './engine/types';

interface Size {
  readonly page: PdfPage;
  readonly width: number;
  readonly height: number;
}

/** Where a page is while it fits the width. Zooming multiplies it. */
interface Place {
  readonly top: number;
  readonly height: number;
}

/** As many pixels as every browser gives a canvas. */
const MOST_PIXELS = 16_000_000;

/** What pdf.js needs to put its invisible, selectable text over the picture. */
const STYLES = `
.crosstive-pdf-text { position: absolute; inset: 0; --scale-round-x: 1px; --scale-round-y: 1px; overflow: clip; line-height: 1; text-align: initial; text-size-adjust: none; -webkit-text-size-adjust: none; forced-color-adjust: none; transform-origin: 0 0; --text-scale-factor: calc(var(--total-scale-factor) * var(--min-font-size)); --min-font-size-inv: calc(1 / var(--min-font-size)) }
.crosstive-pdf-text :is(span, br) { position: absolute; color: transparent; white-space: pre; cursor: text; transform-origin: 0% 0% }
.crosstive-pdf-text > :not(.markedContent), .crosstive-pdf-text .markedContent span:not(.markedContent) { --font-height: 0; --scale-x: 1; --rotate: 0deg; font-size: calc(var(--text-scale-factor) * var(--font-height)); transform: rotate(var(--rotate)) scaleX(var(--scale-x)) scale(var(--min-font-size-inv)) }
.crosstive-pdf-text[data-main-rotation='90'] { transform: rotate(90deg) translateY(-100%) }
.crosstive-pdf-text[data-main-rotation='180'] { transform: rotate(180deg) translate(-100%, -100%) }
.crosstive-pdf-text[data-main-rotation='270'] { transform: rotate(270deg) translateX(-100%) }
.crosstive-pdf-text .markedContent { display: contents }
.crosstive-pdf-text ::selection { color: transparent; background: rgb(0 100 255 / 0.3) }
.crosstive-pdf-text br::selection { background: transparent }
`;

export class Pages {
  private readonly sheet = document.createElement('div');
  private readonly shown = new Map<number, PageView>();
  private readonly resizing = new ResizeObserver(() => this.arrange());
  private places: readonly Place[] = [];
  private zoom = 1;
  /** The width the places are for. */
  private width = 0;
  private lastPage: number | null = null;
  /** How far apart two fingers were, and the zoom they began with. */
  private pinch: {readonly distance: number; readonly zoom: number} | null = null;
  private settling: ReturnType<typeof setTimeout> | undefined;

  static async measure(file: PdfDocument): Promise<readonly Size[]> {
    return Promise.all(
      Array.from({length: file.numPages}, async (_, index) => {
        const page = await file.getPage(index + 1);
        const {width, height} = page.getViewport({scale: 1});
        return {page, width, height};
      }),
    );
  }

  constructor(
    private readonly library: PdfJs,
    private readonly file: PdfDocument,
    private readonly sizes: readonly Size[],
    private readonly box: HTMLElement,
    /** The page to show once the box has a size. */
    private waiting: number | null,
    private readonly latest: {readonly current: Partial<PdfViewProps & PdfViewEvents>},
  ) {
    addStyles();
    this.sheet.style.position = 'relative';
    box.append(this.sheet);
    box.addEventListener('scroll', this.draw);
    box.addEventListener('wheel', this.onWheel, {passive: false});
    box.addEventListener('touchstart', this.onTouch, {passive: false});
    box.addEventListener('touchmove', this.onTouch, {passive: false});
    box.addEventListener('touchend', this.onTouch);
    box.addEventListener('touchcancel', this.onTouch);
    // It also tells the first size.
    this.resizing.observe(box);
  }

  close(): void {
    clearTimeout(this.settling);
    this.resizing.disconnect();
    this.box.removeEventListener('scroll', this.draw);
    this.box.removeEventListener('wheel', this.onWheel);
    this.box.removeEventListener('touchstart', this.onTouch);
    this.box.removeEventListener('touchmove', this.onTouch);
    this.box.removeEventListener('touchend', this.onTouch);
    this.box.removeEventListener('touchcancel', this.onTouch);
    this.shown.forEach((view) => view.remove());
    this.sheet.remove();
  }

  /** Shows the top of a page, or of the last one when there is no such page. */
  show(page: number): void {
    if (this.places.length === 0) {
      this.waiting = page;
      return;
    }
    this.box.scrollTo(0, this.places[Math.min(page, this.places.length - 1)]!.top * this.zoom);
    this.draw();
  }

  /** Places the pages in the width of the box, with the same page on top. */
  arrange(): void {
    const {clientWidth: width} = this.box;
    if (width === 0) {
      return;
    }
    const page = this.waiting ?? (width === this.width ? null : this.lastPage);
    const gap = Math.max(this.latest.current.pageGap ?? 8, 0);
    let top = 0;
    this.width = width;
    this.places = this.sizes.map((size) => {
      const place = {top, height: size.width === 0 ? 0 : (width * size.height) / size.width};
      top += place.height + gap;
      return place;
    });
    this.waiting = null;
    this.zoomTo(this.zoom, 0, 0);
    if (page !== null) {
      this.show(page);
    }
  }

  /** Zooms around a point of the box, which stays where it is. */
  private zoomTo(value: number, x: number, y: number): void {
    const {box, sheet, places, width} = this;
    const zoom = Math.min(Math.max(value, 1), Math.max(this.latest.current.maxZoom ?? 4, 1));
    const change = zoom / this.zoom;
    const {scrollLeft, scrollTop} = box;
    const last = places.at(-1);
    if (last === undefined) {
      return;
    }
    this.zoom = zoom;
    sheet.style.width = `${width * zoom}px`;
    sheet.style.height = `${(last.top + last.height) * zoom}px`;
    this.shown.forEach((view, page) => view.place(places[page]!, width, zoom));
    box.scrollTo((scrollLeft + x) * change - x, (scrollTop + y) * change - y);
    this.draw();
  }

  private readonly draw = (): void => {
    const {box, places, shown, width, zoom} = this;
    const top = box.scrollTop / zoom;
    const height = box.clientHeight / zoom;
    const middle = top + height / 2;
    places.forEach((place, page) => {
      // One screen ahead in both directions, so scrolling meets few empty pages.
      const isNear = place.top < top + 2 * height && place.top + place.height > top - height;
      const view = shown.get(page);
      if (!isNear) {
        view?.remove();
        shown.delete(page);
      } else if (!view) {
        const added = new PageView(this.library, this.sizes[page]!.page, this.follow);
        shown.set(page, added);
        this.sheet.append(added.element);
        added.place(place, width, zoom);
      }
    });
    clearTimeout(this.settling);
    // Pages are drawn again in full detail once the user holds still.
    this.settling = setTimeout(() => shown.forEach((view) => view.sharpen()), 120);
    const page = Math.max(
      places.findLastIndex((place) => place.top <= middle),
      0,
    );
    if (places.length > 0 && page !== this.lastPage && this.waiting === null) {
      this.lastPage = page;
      this.latest.current.onPageChanged?.({page, pageCount: places.length});
    }
  };

  /** A browser tells a pinch on a trackpad as a wheel with Control. */
  private readonly onWheel = (event: WheelEvent): void => {
    if (!event.ctrlKey) {
      return;
    }
    event.preventDefault();
    const {left, top} = this.box.getBoundingClientRect();
    this.zoomTo(this.zoom * Math.exp(-event.deltaY / 100), event.clientX - left, event.clientY - top);
  };

  private readonly onTouch = (event: TouchEvent): void => {
    const [first, second] = event.touches;
    if (!first || !second) {
      this.pinch = null;
      return;
    }
    event.preventDefault();
    const distance = Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY);
    if (event.type === 'touchstart' || !this.pinch) {
      this.pinch = {distance: Math.max(distance, 1), zoom: this.zoom};
      return;
    }
    const {left, top} = this.box.getBoundingClientRect();
    this.zoomTo(
      (this.pinch.zoom * distance) / this.pinch.distance,
      (first.clientX + second.clientX) / 2 - left,
      (first.clientY + second.clientY) / 2 - top,
    );
  };

  private readonly follow = async (link: Link): Promise<void> => {
    if (link.url !== undefined) {
      this.latest.current.onLinkPressed?.({url: link.url});
      return;
    }
    const target = typeof link.dest === 'string' ? await this.file.getDestination(link.dest) : link.dest;
    const page = target?.[0];
    if (typeof page === 'number') {
      this.show(page);
    } else if (typeof page === 'object' && page !== null) {
      this.show(await this.file.getPageIndex(page));
    }
  };
}

interface Link {
  readonly url?: string;
  readonly dest?: string | readonly unknown[] | null;
}

/** One page: its picture, its text to select, and its links. */
class PageView {
  readonly element = document.createElement('div');
  private readonly text = document.createElement('div');
  private canvas: HTMLCanvasElement | null = null;
  /** The width in pixels of the picture that shows or is being drawn. */
  private drawn = 0;
  private stop: (() => void) | null = null;
  private isRemoved = false;
  private readonly layer: {render(): Promise<unknown>; cancel(): void};

  constructor(
    library: PdfJs,
    private readonly page: PdfPage,
    private readonly follow: (link: Link) => Promise<void>,
  ) {
    this.element.style.cssText = 'position: absolute; left: 0; background: white; overflow: hidden';
    this.text.className = 'crosstive-pdf-text';
    this.element.append(this.text);
    this.layer = new library.TextLayer({
      textContentSource: page.streamTextContent(),
      container: this.text,
      viewport: page.getViewport({scale: 1}),
    });
    // Without its text or links a page still shows, so neither fails the view.
    this.layer.render().catch(this.report);
    this.addLinks().catch(this.report);
  }

  place({top, height}: Place, width: number, zoom: number): void {
    const {style} = this.element;
    style.top = `${top * zoom}px`;
    style.width = `${width * zoom}px`;
    style.height = `${height * zoom}px`;
    style.setProperty('--total-scale-factor', String((width * zoom) / this.page.getViewport({scale: 1}).width));
  }

  remove(): void {
    this.isRemoved = true;
    this.stop?.();
    this.layer.cancel();
    this.element.remove();
  }

  /** Draws the page at the size it has now, unless it is drawn already. */
  sharpen(): void {
    const {clientWidth: width, clientHeight: height} = this.element;
    const full = width * devicePixelRatio;
    const pixels = Math.floor(full * Math.min(Math.sqrt(MOST_PIXELS / (full * height * devicePixelRatio)), 1));
    if (pixels < 1 || pixels === this.drawn) {
      return;
    }
    this.stop?.();
    this.drawn = pixels;
    const size = this.page.getViewport({scale: 1});
    const viewport = this.page.getViewport({scale: pixels / size.width});
    const canvas = document.createElement('canvas');
    canvas.width = pixels;
    canvas.height = Math.max(Math.round(viewport.height), 1);
    canvas.style.cssText = 'position: absolute; width: 100%; height: 100%';
    const task = this.page.render({canvas, viewport});
    let isStopped = false;
    this.stop = () => {
      isStopped = true;
      task.cancel();
    };
    task.promise.then(
      () => {
        // The old picture stays until the new one is there.
        this.canvas?.remove();
        this.canvas = canvas;
        this.element.prepend(canvas);
      },
      // A picture that a newer one replaced ends with an error too.
      cause => isStopped || this.report(cause),
    );
  }

  /** What a removed page was doing ends with an error too. */
  private readonly report = (cause: unknown): void => {
    if (!this.isRemoved) {
      console.warn('Crosstive could not show a part of the PDF page.', cause);
    }
  };

  private async addLinks(): Promise<void> {
    const viewport = this.page.getViewport({scale: 1});
    const {width, height} = viewport;
    for (const {subtype, rect, url, dest} of await this.page.getAnnotations()) {
      if (subtype !== 'Link' || (url === undefined && !dest)) {
        continue;
      }
      const [x1, y1] = viewport.convertToViewportPoint(rect[0], rect[1]);
      const [x2, y2] = viewport.convertToViewportPoint(rect[2], rect[3]);
      const link = document.createElement('a');
      link.setAttribute('role', 'link');
      link.tabIndex = 0;
      if (url !== undefined) {
        link.ariaLabel = url;
      }
      const {style} = link;
      style.cssText = 'position: absolute; cursor: pointer';
      style.left = `${(Math.min(x1, x2) / width) * 100}%`;
      style.top = `${(Math.min(y1, y2) / height) * 100}%`;
      style.width = `${(Math.abs(x2 - x1) / width) * 100}%`;
      style.height = `${(Math.abs(y2 - y1) / height) * 100}%`;
      const press = () => void this.follow({url, dest});
      link.addEventListener('click', press);
      link.addEventListener('keydown', (event) => event.key === 'Enter' && press());
      this.element.append(link);
    }
  }
}

function addStyles(): void {
  const id = 'crosstive-pdf-styles';
  if (!document.getElementById(id)) {
    const styles = document.createElement('style');
    styles.id = id;
    styles.textContent = STYLES;
    document.head.append(styles);
  }
}
