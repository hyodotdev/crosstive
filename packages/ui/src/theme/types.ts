import type { Colors } from "./colors";

/** The families a text is drawn in, one name for each weight. */
export interface FontFamilies {
  /** Regular text, and any weight without a name of its own. */
  normal: string;
  /** Thin text. */
  thin?: string;
  /** Bold text. */
  bold?: string;
}

/**
 * The fonts of `Typography` and of the components built on it. A family is the
 * file name, without its extension, of a font listed under `fonts` in
 * crosstive.json.
 */
export interface ThemeFont {
  /** Body text. */
  body: FontFamilies;
  /** Titles and headings. They use `body` without it. */
  heading?: FontFamilies;
}

/** What every theme has, before an app adds to it. */
export interface BaseTheme extends Colors {
  /** Whether the window is at least as tall as it is wide. */
  isPortrait: boolean;
  /** The phone size class of the window. */
  isMobile: boolean;
  /** The tablet size class of the window. */
  isTablet: boolean;
  /** The desktop size class of the window. */
  isDesktop: boolean;
  /** The fonts given to `UIProvider`. The platform's font without them. */
  font?: ThemeFont;
}

/**
 * The colors an app adds to its theme. It is empty until the app describes
 * them, which it does once:
 *
 * ```ts
 * declare module "@crosstive/ui" {
 *   interface AppTheme {
 *     bg: { card: string };
 *   }
 * }
 * ```
 */
export interface AppTheme {}

/** The theme that components, `styled` templates, and `useTheme` read. */
export type Theme = BaseTheme & AppTheme;

/**
 * The colors one theme changes or adds. A built-in color that is left out
 * keeps its default. One that the app added with `AppTheme` has none, so it
 * has to be given.
 */
export type ThemeColors = AppTheme & {
  [Group in "bg" | "role" | "text"]?: Partial<Colors[Group]>;
} & {
  button?: {
    [Name in keyof Colors["button"]]?: Partial<Colors["button"][Name]>;
  };
};

/** The colors `customTheme` changes, for the light and the dark theme. */
export interface CustomTheme {
  /** Colors of the light theme. */
  light?: ThemeColors;
  /** Colors of the dark theme. */
  dark?: ThemeColors;
}
