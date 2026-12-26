import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Appearance, Platform, useWindowDimensions } from "react-native";

import { useDebouncedColorScheme } from "../hooks/useDebouncedColorScheme";
import { dark, light } from "./colors";
import type { BaseTheme, CustomTheme, Theme, ThemeFont } from "./types";

export type ThemeType = "light" | "dark";

/** A theme to stay in, or `system` to follow the device. */
export type ThemeChoice = ThemeType | "system";

export interface ThemeConfig {
  /**
   * Starts in this theme, whatever the system uses. `system`, the default,
   * follows the device. A new value changes the theme at once.
   */
  initialThemeType?: ThemeChoice;
  /** Colors to change or add, for the light and the dark theme. */
  customTheme?: CustomTheme;
  /**
   * How the size flags of the theme read. `mobile-first`, the default, adds a
   * flag at each larger size; `desktop-first` adds one at each smaller size.
   */
  responsiveDesignMode?: "mobile-first" | "desktop-first";
}

export interface ThemeState {
  /** The theme on screen, or `null` until the system reports one. */
  themeType: ThemeType | null;
  /** Its colors, size flags, and fonts. */
  theme: Theme;
  /**
   * Changes to the given theme, or to the other one without an argument.
   * `system` follows the device again.
   */
  changeThemeType: (themeType?: ThemeChoice) => void;
}

const MOBILE_MAX_WIDTH = 767;
const TABLET_MAX_WIDTH = 992;

type Tree = { [key: string]: unknown };
const isTree = (value: unknown): value is Tree =>
  typeof value === "object" && value !== null;

const fixed = (choice: ThemeChoice | undefined): ThemeType | undefined =>
  choice === "system" ? undefined : choice;

/** `base` with what `custom` sets, at any depth. */
function merged<T extends Tree>(base: T, custom: object | undefined): T {
  const result: Tree = { ...base };
  for (const [key, value] of Object.entries(custom ?? {})) {
    const below = result[key];
    if (value !== undefined) {
      result[key] =
        isTree(value) && isTree(below) ? merged(below, value) : value;
    }
  }
  return result as T;
}

/**
 * The previous object while the new one has the same content. A custom theme
 * is often written inline, which makes it a new object on every render; this
 * keeps that from rebuilding the theme and re-rendering everything that reads
 * it.
 */
function useSameContent<T>(value: T): T {
  const previous = useRef({ value, content: JSON.stringify(value) });
  const content = JSON.stringify(value);

  if (previous.current.content !== content) {
    previous.current = { value, content };
  }

  return previous.current.value;
}

/**
 * Tells the system which theme the app chose, so that what the system draws
 * matches it: the clock, the keyboard, alerts, and pickers.
 */
function useAppAppearance(chosen: ThemeType | undefined): void {
  const told = useRef(false);
  useEffect(() => {
    // A browser takes its scheme from the system alone.
    if (Platform.OS === "web" || (!chosen && !told.current)) return;
    Appearance.setColorScheme(chosen ?? "auto");
    told.current = chosen !== undefined;
  }, [chosen]);
}

/**
 * The theme of the app: which one is on, and what it is made of. With `part`
 * it is the theme of a part of the app, and the system is not told.
 */
export function useThemeState(
  {
    initialThemeType,
    customTheme: givenCustomTheme,
    responsiveDesignMode = "mobile-first",
    font: givenFont,
  }: ThemeConfig & { font?: ThemeFont },
  part = false,
): ThemeState {
  const customTheme = useSameContent(givenCustomTheme);
  const font = useSameContent(givenFont);
  const { width, height } = useWindowDimensions();
  const mobileFirst = responsiveDesignMode === "mobile-first";

  const isPortrait = height >= width;
  const isMobile = mobileFirst || width <= MOBILE_MAX_WIDTH;
  const isTablet = mobileFirst
    ? width >= MOBILE_MAX_WIDTH
    : width > MOBILE_MAX_WIDTH && width <= TABLET_MAX_WIDTH;
  const isDesktop = !mobileFirst || width >= TABLET_MAX_WIDTH;

  const system = useDebouncedColorScheme() ?? null;
  // What the app or the person chose. The system has no say while it is set.
  const [chosen, setChosen] = useState(fixed(initialThemeType));
  const themeType = chosen ?? system;

  useEffect(() => setChosen(fixed(initialThemeType)), [initialThemeType]);

  const shown = useRef(themeType);
  useEffect(() => {
    shown.current = themeType;
  }, [themeType]);

  const changeThemeType = useCallback((next?: ThemeChoice): void => {
    setChosen((current) =>
      next
        ? fixed(next)
        : // Without a scheme from the system the light theme is on screen.
          (current ?? shown.current) === "dark"
          ? "light"
          : "dark",
    );
  }, []);

  useAppAppearance(part ? undefined : chosen);

  // It keeps its identity until what it is made of changes, so a parent that
  // renders again, or a window resized within one size class, does not render
  // every component that reads the theme.
  const theme = useMemo<Theme>(() => {
    const type = themeType === "dark" ? "dark" : "light";
    const base: BaseTheme = {
      ...merged(type === "dark" ? dark : light, customTheme?.[type]),
      isPortrait,
      isMobile,
      isTablet,
      isDesktop,
      font,
    };
    // The colors an app added to `Theme` came with its `customTheme`.
    return base as Theme;
  }, [customTheme, font, isDesktop, isMobile, isPortrait, isTablet, themeType]);

  return useMemo(
    () => ({ themeType, theme, changeThemeType }),
    [changeThemeType, theme, themeType],
  );
}
