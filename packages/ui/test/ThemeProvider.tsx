import type { ReactElement, ReactNode } from "react";
import { ThemeProvider as StyledThemeProvider } from "@crosstive/ui/styled";

import type { ThemeFont } from "../src/theme/types";
import { useThemeState, type ThemeConfig } from "../src/theme/useThemeState";

export type { ThemeType } from "../src/theme/useThemeState";

/** The theme of `UIProvider` without its overlays. */
export function ThemeProvider({
  children,
  ...config
}: ThemeConfig & { children: ReactNode; font?: ThemeFont }): ReactElement {
  const { theme } = useThemeState(config);

  return <StyledThemeProvider theme={theme}>{children}</StyledThemeProvider>;
}
