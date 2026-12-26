import {
  createContext,
  useContext,
  useEffect,
  useInsertionEffect,
  useMemo,
  useRef,
  type ReactElement,
  type ReactNode,
} from "react";
import { Platform } from "react-native";
import {
  initialWindowMetrics,
  SafeAreaInsetsContext,
  SafeAreaProvider,
} from "react-native-safe-area-context";
import { ThemeProvider } from "@crosstive/ui/styled";

import {
  ActionSheet,
  type ActionSheetContext,
} from "../components/ActionSheet/ActionSheet";
import AlertDialog, {
  type AlertDialogContext,
} from "../components/AlertDialog/AlertDialog";
import { ICON_FONT } from "../components/Icon/font";
import Snackbar, {
  type SnackbarContext,
  type SnackbarOptions,
} from "../components/Snackbar/Snackbar";
import type { ThemeFont } from "../theme/types";
import {
  useThemeState,
  type ThemeConfig,
  type ThemeState,
} from "../theme/useThemeState";
import { loadFont } from "../utils/dom";

export interface UIContext extends ThemeState {
  /** Shows a short message at the bottom of the screen. */
  snackbar: SnackbarContext;
  /** Shows a dialog that asks for an answer. */
  alertDialog: AlertDialogContext;
  /** Shows a list of actions from the bottom of the screen. */
  actionSheet: ActionSheetContext;
}

export interface UIProviderProps {
  /**
   * How the theme starts and what it is made of: `initialThemeType` to start
   * in one theme instead of following the system, `customTheme` to change
   * colors, and `responsiveDesignMode` for how the size flags read.
   */
  themeConfig?: ThemeConfig;
  /**
   * The fonts of `Typography` and of the components built on it. Without it,
   * text uses the platform font.
   */
  font?: ThemeFont;
  /**
   * Defaults for every `snackbar.open()` call, such as a `color`, a `timer`
   * or `styles`. An option passed to `open()` replaces the default of the
   * same name; `styles` is replaced as a whole, not merged part by part.
   */
  snackbarConfig?: SnackbarOptions;
  /** The application. */
  children: ReactNode;
}

/** A browser and a server tell no metrics before the first drawing. */
const WEB_METRICS =
  Platform.OS === "web"
    ? {
        frame: { x: 0, y: 0, width: 0, height: 0 },
        insets: { top: 0, right: 0, bottom: 0, left: 0 },
      }
    : undefined;

const Context = createContext<UIContext | null>(null);

/** Gives the app its theme, and the sheets and messages of `useUI`. */
export function UIProvider({
  themeConfig,
  font,
  snackbarConfig,
  children,
}: UIProviderProps): ReactElement {
  // Inside another provider this one themes a part of the app, and adds no view
  // of its own there: one would change the layout of that part.
  const part = useContext(Context) !== null;
  const themeState = useThemeState({ ...themeConfig, font }, part);
  // Without initial metrics SafeAreaProvider renders nothing until it has
  // measured. A parent provider already supplies its own.
  const parentInsets = useContext(SafeAreaInsetsContext);
  const snackbarRef = useRef<SnackbarContext>(null);
  const alertDialogRef = useRef<AlertDialogContext>(null);
  const actionSheetRef = useRef<ActionSheetContext>(null);

  // Read when a snackbar opens, so a new config does not change the context.
  // An insertion effect runs before any effect of a child that opens one.
  const snackbarDefaults = useRef(snackbarConfig);
  useInsertionEffect(() => {
    snackbarDefaults.current = snackbarConfig;
  }, [snackbarConfig]);

  // The icons of a message or a dialog would otherwise come after it.
  useEffect(() => loadFont(ICON_FONT), []);

  // Stable for the life of the provider, so they can go in dependency arrays.
  const overlays = useMemo<
    Pick<UIContext, "snackbar" | "alertDialog" | "actionSheet">
  >(
    () => ({
      snackbar: {
        open: (options) =>
          snackbarRef.current?.open({
            ...snackbarDefaults.current,
            ...options,
          }),
        close: () => snackbarRef.current?.close(),
      },
      alertDialog: {
        open: (options) => alertDialogRef.current?.open(options),
        close: () => alertDialogRef.current?.close(),
      },
      actionSheet: { open: (options) => actionSheetRef.current?.open(options) },
    }),
    [],
  );

  const context = useMemo<UIContext>(
    () => ({ ...themeState, ...overlays }),
    [overlays, themeState],
  );

  const content = (
    <>
      {children}
      <Snackbar ref={snackbarRef} />
      <AlertDialog ref={alertDialogRef} />
      <ActionSheet
        dark={themeState.themeType === "dark"}
        ref={actionSheetRef}
      />
    </>
  );

  return (
    <Context value={context}>
      <ThemeProvider theme={themeState.theme}>
        {part ? (
          content
        ) : (
          <SafeAreaProvider
            initialMetrics={
              parentInsets ? undefined : (initialWindowMetrics ?? WEB_METRICS)
            }
          >
            {content}
          </SafeAreaProvider>
        )}
      </ThemeProvider>
    </Context>
  );
}

/** The theme, and what opens a snackbar, a dialog, or an action sheet. */
export function useUI(): UIContext {
  const context = useContext(Context);
  if (!context) {
    throw new Error(
      "useUI needs a UIProvider above it. Wrap the app in <UIProvider>.",
    );
  }
  return context;
}
