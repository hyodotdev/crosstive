export type Style = Record<string, any>;

/** An interpolation that is used as it is, for example `${p => p.$size}px`. */
export class Slot {
  constructor(index: number);
  readonly index: number;
}

/** Text around one or more interpolations. Numbers are interpolation indexes. */
export class SlotText {
  constructor(parts: ReadonlyArray<string | number>);
  readonly parts: ReadonlyArray<string | number>;
}

/**
 * One step of a dynamic style, in source order.
 * `key: null` is a mixin: an interpolation that stands for whole declarations.
 */
export interface DynamicEntry {
  key: string | null;
  value: any;
}

export interface ParsedTemplate {
  static: Style;
  dynamic: DynamicEntry[];
  /** Input that was skipped or looks like a mistake. */
  warnings: string[];
}

/** Turns the value of a shorthand into the properties it sets. */
export type Expander = (value: string, key: string) => Style | undefined;

export interface Resolved {
  style?: Style;
  value?: any;
}

export function replacedBy(key: string): string[];
/** Writes declarations over `target` so that the later one wins, as in CSS. */
export function assignStyle(target: Style, style: Style): void;
export function overrideBelow(
  next: Style,
  below: Style | null | undefined,
  alsoBelow?: Style | null | undefined,
): Style;
export function parseScalar(text: string): any;
export function isShorthand(key: string): boolean;
export function parseDeclaration(key: string, value: string): Style;
export function toStyleProperty(name: string): string;
export function normalizeValue(value: any, props?: any): any;
export function normalizeDeclaration(
  key: string,
  value: any,
  props?: any,
): Style;
export function normalizeProperty(key: string, value: any, props?: any): any;
export function normalizeStyles(source: Style, props?: any): Style;
export function joinTemplate(strings: ReadonlyArray<string>): string;
export function parseTemplate(css: string): ParsedTemplate;
