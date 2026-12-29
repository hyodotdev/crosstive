// The DatePicker module on the web: the browser's own date and time fields.

import {createElement, useState} from 'react';
import {moduleError, type WebView} from 'crosstive/src/web';

import type {
  DateMode,
  DatePickerViewEvents,
  DatePickerViewHandle,
  DatePickerViewProps,
  PickOptions,
} from '../src';

const invalid = (message: string): Error =>
  moduleError('DatePicker', 'DatePickerError', 'invalid-input', {message});
const notAllowed = (): Error => moduleError('DatePicker', 'DatePickerError', 'unavailable');

const TYPES: Record<DateMode, string> = {date: 'date', time: 'time', 'date-time': 'datetime-local'};

const FORMS: Record<DateMode, {pattern: RegExp; example: string}> = {
  date: {pattern: /^(\d{4})-(\d{2})-(\d{2})$/, example: 'a date such as 2026-12-22'},
  time: {pattern: /^(\d{2}):(\d{2})$/, example: 'a time such as 14:30'},
  'date-time': {
    pattern: /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/,
    example: 'a date and time such as 2026-12-22T14:30',
  },
};

/** What a field holds, without the seconds some browsers add, or `null` when it is empty. */
function fieldValue(input: HTMLInputElement, mode: DateMode): string | null {
  const length = {date: 10, time: 5, 'date-time': 16}[mode];
  return input.value === '' ? null : input.value.slice(0, length);
}

/** Whether `text` is in the form of `mode` and names a day and a time that exist. */
function isValue(text: string, mode: DateMode): boolean {
  const match = FORMS[mode].pattern.exec(text);
  if (match === null) {
    return false;
  }
  const parts = match.slice(1).map(Number);
  const [year = 0, month = 0, day = 0, hour = 0, minute = 0] =
    mode === 'time' ? [2001, 1, 1, ...parts] : mode === 'date' ? [...parts, 0, 0] : parts;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0;
  return year >= 1 && day >= 1 && day <= days && hour < 24 && minute < 60;
}

/** Now on the device, in the form of `mode`. */
function now(mode: DateMode): string {
  const at = new Date();
  const two = (value: number): string => String(value).padStart(2, '0');
  const date = `${String(at.getFullYear()).padStart(4, '0')}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
  const time = `${two(at.getHours())}:${two(at.getMinutes())}`;
  return mode === 'date' ? date : mode === 'time' ? time : `${date}T${time}`;
}

interface Setup {
  readonly mode: DateMode;
  readonly value: string;
  readonly minimum: string | null;
  readonly maximum: string | null;
}

/** Texts of one form sort as their values do. */
function clamp(value: string, {minimum, maximum}: Setup): string {
  const low = minimum !== null && value < minimum ? minimum : value;
  return maximum !== null && low > maximum ? maximum : low;
}

function read(options: PickOptions): Setup {
  const mode = options.mode ?? 'date';
  const checked = (text: string | null | undefined, name: string): string | null => {
    if (text === null || text === undefined) {
      return null;
    }
    if (!isValue(text, mode)) {
      throw invalid(`\`${name}\` "${text}" is not ${FORMS[mode].example}.`);
    }
    return text;
  };
  const minimum = checked(options.minimum, 'minimum');
  const maximum = checked(options.maximum, 'maximum');
  if (minimum !== null && maximum !== null && minimum > maximum) {
    throw invalid(`\`minimum\` ${minimum} is after \`maximum\` ${maximum}.`);
  }
  const interval = options.minuteIntervalIOS ?? 1;
  if (interval < 1 || interval > 30 || 60 % interval !== 0) {
    throw invalid(`\`minuteIntervalIOS\` ${interval} does not divide 60 or is more than 30.`);
  }
  const setup = {mode, value: checked(options.value, 'value') ?? now(mode), minimum, maximum};
  return {...setup, value: clamp(setup.value, setup)};
}

/** Sets the field's type and its bounds; a minute is its smallest step. */
function limit(input: HTMLInputElement, setup: Setup): void {
  input.type = TYPES[setup.mode];
  input.min = setup.minimum ?? '';
  input.max = setup.maximum ?? '';
  if (setup.mode !== 'date') {
    input.step = '60';
  }
}

let open = false;

/** The CSS `color-scheme` of the choice; none follows the page. */
const schemeOf = (dark: boolean | null) => (dark === null ? undefined : dark ? 'dark' : 'light');

/**
 * Opens the browser's picker on a hidden field in the middle of the page. A browser reports
 * no event when its picker closes without a choice, so a cancel is seen when the field loses
 * focus, at the user's next tap or key press, or on Escape.
 */
function choose(
  setup: Setup,
  dark: boolean | null,
  label: string | null,
): Promise<string | null> {
  // A browser opens its picker only right after the user taps or presses a key.
  if (navigator.userActivation?.isActive === false) {
    throw notAllowed();
  }
  const input = document.createElement('input');
  limit(input, setup);
  input.value = setup.value;
  input.tabIndex = -1;
  input.setAttribute('aria-label', label ?? TYPES[setup.mode]);
  // A 16 px font keeps Safari from zooming in when the field takes focus.
  input.style.cssText =
    'position:fixed;left:50%;top:50%;width:1px;height:1px;padding:0;border:0;opacity:0;font-size:16px;';
  input.style.colorScheme = schemeOf(dark) ?? '';
  document.body.append(input);

  return new Promise((resolve, reject) => {
    let changed: string | null = null;
    let settled = false;
    /** Removing the focused field fires `blur`, so only the first answer counts. */
    const settle = (answer: () => void): void => {
      if (settled) {
        return;
      }
      settled = true;
      answer();
      input.remove();
    };
    const finish = (value: string | null): void => settle(() => resolve(value));
    input.addEventListener('change', () => {
      changed = fieldValue(input, setup.mode);
      // A date and time field reports each part as the user sets it, so it waits for the field to close.
      if (setup.mode !== 'date-time') {
        finish(changed);
      }
    });
    input.addEventListener('blur', () => finish(changed));
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        finish(null);
      }
    });
    input.focus({preventScroll: true});
    if (typeof input.showPicker !== 'function') {
      input.click();
      return;
    }
    try {
      input.showPicker();
    } catch (thrown) {
      const refused = thrown instanceof DOMException && thrown.name === 'NotAllowedError';
      settle(() => reject(refused ? notAllowed() : thrown));
    }
  });
}

export async function pick(options: PickOptions): Promise<string | null> {
  const setup = read(options);
  if (open) {
    throw moduleError('DatePicker', 'DatePickerError', 'busy');
  }
  open = true;
  try {
    const chosen = await choose(setup, options.dark ?? null, options.title ?? null);
    return chosen !== null && isValue(chosen, setup.mode) ? clamp(chosen, setup) : null;
  } finally {
    open = false;
  }
}

/** The browser's date or time field, showing the value its props hold. */
export const DatePickerView: WebView<
  DatePickerViewProps,
  DatePickerViewEvents,
  DatePickerViewHandle
> = (props) => {
  const {
    value,
    mode = null,
    minimum = null,
    maximum = null,
    accentColor = null,
    dark = null,
  } = props;
  const {enabled = null, onChanged} = props;
  const kind = mode ?? 'date';
  const bound = (text: string | null): string | null =>
    text !== null && isValue(text, kind) ? text : null;
  const setup: Setup = {mode: kind, value, minimum: bound(minimum), maximum: bound(maximum)};
  /** What the user typed that the app has not heard of, and the app's value it began from. */
  const [draft, setDraft] = useState<{text: string; from: string} | null>(null);
  // A new value from the app replaces what the user typed.
  if (draft !== null && draft.from !== value) {
    setDraft(null);
  }
  const report = (next: string): void => {
    setDraft(null);
    if (next !== value) {
      onChanged?.({value: next});
    }
  };
  /** The user is done typing: a value outside the bounds moves into them. */
  const commit = ({currentTarget}: {currentTarget: HTMLInputElement}): void => {
    if (draft === null) {
      return;
    }
    const typed = fieldValue(currentTarget, kind);
    report(typed !== null && isValue(typed, kind) ? clamp(typed, setup) : value);
  };
  return createElement('input', {
    type: TYPES[kind],
    value: draft?.text ?? (isValue(value, kind) ? value : ''),
    min: setup.minimum ?? undefined,
    max: setup.maximum ?? undefined,
    step: kind === 'date' ? undefined : 60,
    disabled: enabled === false,
    onChange: (event: {currentTarget: HTMLInputElement}) => {
      const next = fieldValue(event.currentTarget, kind);
      if (next !== null && isValue(next, kind) && clamp(next, setup) === next) {
        report(next);
      } else {
        // The first digit of a year is a year too, so the rest may still come.
        setDraft({text: event.currentTarget.value, from: value});
      }
    },
    onBlur: commit,
    onKeyDown: (event: {key: string; currentTarget: HTMLInputElement}) => {
      if (event.key === 'Enter') {
        commit(event);
      }
    },
    style: {
      width: '100%',
      height: '100%',
      boxSizing: 'border-box',
      padding: '0 12px',
      // React Native for Web sets no font a field could inherit.
      font: '16px system-ui, sans-serif',
      accentColor: accentColor ?? undefined,
      colorScheme: schemeOf(dark),
    },
  });
};
