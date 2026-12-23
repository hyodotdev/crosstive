// What the module uses of pdf.js, left on `globalThis` by a plain script.
import {getDocument, GlobalWorkerOptions, TextLayer} from 'pdfjs-dist/legacy/build/pdf.mjs';

globalThis.crosstivePdfJs = {getDocument, GlobalWorkerOptions, TextLayer};
