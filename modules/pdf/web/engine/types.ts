// The part of pdf.js the module uses.

export interface PdfJs {
  getDocument(options: {
    url: string;
    password?: string;
    cMapUrl: string;
    standardFontDataUrl: string;
    wasmUrl: string;
    BinaryDataFactory: new () => {fetch(file: DataFile): Promise<Uint8Array>};
    verbosity: number;
  }): {readonly promise: Promise<PdfDocument>; destroy(): Promise<void>};
  readonly GlobalWorkerOptions: {workerSrc: string};
  readonly TextLayer: new (options: {
    textContentSource: ReadableStream;
    container: HTMLElement;
    viewport: Viewport;
  }) => {render(): Promise<unknown>; cancel(): void};
}

/** A file pdf.js needs for some PDF files only. */
export interface DataFile {
  readonly kind: 'cMapUrl' | 'standardFontDataUrl' | 'wasmUrl';
  readonly filename: string;
}

export interface PdfDocument {
  readonly numPages: number;
  /** The first page is `1`. */
  getPage(number: number): Promise<PdfPage>;
  getMetadata(): Promise<{readonly info: {readonly Title?: unknown; readonly Author?: unknown}}>;
  getDestination(name: string): Promise<readonly unknown[] | null>;
  /** The first page is `0`. */
  getPageIndex(reference: object): Promise<number>;
}

export interface PdfPage {
  getViewport(options: {scale: number}): Viewport;
  render(options: {canvas: HTMLCanvasElement; viewport: Viewport}): {readonly promise: Promise<void>; cancel(): void};
  getTextContent(): Promise<{readonly items: readonly {readonly str?: string; readonly hasEOL?: boolean}[]}>;
  streamTextContent(): ReadableStream;
  getAnnotations(): Promise<readonly Annotation[]>;
}

/** A page at some size, after its rotation. */
export interface Viewport {
  readonly width: number;
  readonly height: number;
  /** A place in the PDF's points, from the top left. */
  convertToViewportPoint(x: number, y: number): readonly [number, number];
}

export interface Annotation {
  readonly subtype: string;
  /** Two corners in the PDF's points. */
  readonly rect: readonly [number, number, number, number];
  readonly url?: string;
  /** Where in the file it leads: a name, or a page and a place on it. */
  readonly dest?: string | readonly unknown[] | null;
}
