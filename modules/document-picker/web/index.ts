// The DocumentPicker module on the web: the browser's file picker, with files returned as blob: URLs.

import {moduleError} from 'crosstive/src/web';

import type {PickedDocument, PickOptions} from '../src';

const error = (code: string, fields: Record<string, unknown> = {}) =>
  moduleError('DocumentPicker', 'DocumentPickerError', code, fields);

/** A MIME type without parameters, checked as iOS and Android do. */
const MIME_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/;

/** The kinds iOS has a file type for, or every file. */
const WILDCARD = /^(image|video|audio|text|font|model|application|\*)\/\*$/;

/** The File System Access API, which only Chromium browsers have. */
type OpenFilePicker = (options: {
  multiple: boolean;
  excludeAcceptAllOption: boolean;
  types?: {accept: Record<string, string[]>}[];
}) => Promise<{getFile(): Promise<File>}[]>;

let busy = false;
let shown: string[] = [];

function checked(types: string[]): string[] {
  const normal = types.map((type) => type.trim().toLowerCase());
  const wrong = types.find(
    (_, index) => !MIME_TYPE.test(normal[index]) && !WILDCARD.test(normal[index]),
  );
  if (wrong !== undefined) {
    throw error('invalid-input', {message: `\`${wrong}\` is not a MIME type.`});
  }
  return normal.includes('*/*') ? [] : [...new Set(normal)];
}

async function withFilePicker(open: OpenFilePicker, types: string[], multiple: boolean) {
  try {
    const handles = await open({
      multiple,
      excludeAcceptAllOption: types.length > 0,
      types:
        types.length > 0 ? [{accept: Object.fromEntries(types.map((t) => [t, []]))}] : undefined,
    });
    return await Promise.all(handles.map((handle) => handle.getFile()));
  } catch (thrown) {
    if (thrown instanceof DOMException && thrown.name === 'AbortError') {
      return [];
    }
    // A cross-origin frame may not open the picker.
    if (thrown instanceof DOMException && thrown.name === 'SecurityError') {
      throw error('unavailable');
    }
    throw thrown;
  }
}

function withInput(types: string[], multiple: boolean): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = types.join(',');
    input.multiple = multiple;
    input.addEventListener('change', () => resolve([...(input.files ?? [])]));
    input.addEventListener('cancel', () => resolve([]));
    input.click();
  });
}

export async function pick(options: PickOptions): Promise<PickedDocument[]> {
  const types = checked(options.types ?? []);
  const multiple = options.multiple === true;
  // A browser opens its picker only right after the user taps or presses a key.
  if (navigator.userActivation?.isActive === false) {
    throw error('unavailable');
  }
  if (busy) {
    throw error('busy');
  }
  busy = true;
  try {
    const open = (window as {showOpenFilePicker?: OpenFilePicker}).showOpenFilePicker;
    const files = await (open
      ? withFilePicker(open.bind(window), types, multiple)
      : withInput(types, multiple));
    const chosen = multiple ? files : files.slice(0, 1);
    if (chosen.length === 0) {
      return [];
    }
    shown.forEach((uri) => URL.revokeObjectURL(uri));
    const picked = chosen.map((file) => ({
      uri: URL.createObjectURL(file),
      name: file.name,
      size: file.size,
      mimeType: file.type === '' ? null : file.type,
      modifiedAt: file.lastModified > 0 ? file.lastModified : null,
    }));
    shown = picked.map((file) => file.uri);
    return picked;
  } catch (thrown) {
    if (thrown instanceof Error && thrown.name === 'DocumentPickerError') {
      throw thrown;
    }
    throw error('failed', {message: thrown instanceof Error ? thrown.message : String(thrown)});
  } finally {
    busy = false;
  }
}
