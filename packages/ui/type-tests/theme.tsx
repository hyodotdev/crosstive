// What an app writes to add its own colors to the theme. Each
// `@ts-expect-error` is a mistake the types must catch.
import { View } from "react-native";

import { UIProvider, useTheme, useUI } from "@crosstive/ui";
import { styled, useTheme as useStyledTheme } from "@crosstive/ui/styled";

declare module "@crosstive/ui" {
  interface AppTheme {
    bg: { scrim: string };
  }
}

export const Scrim = styled(View)`
  background-color: ${({ theme }) => theme.bg.scrim};
`;

export const Wrong = styled(View)`
  background-color: ${
    // @ts-expect-error no such color
    ({ theme }) => theme.bg.scrimm
  };
`;

export function Colors(): string[] {
  const { theme, themeType } = useUI();
  // @ts-expect-error a theme is light or dark
  if (themeType === "sepia") return [];
  return [
    theme.bg.scrim,
    theme.bg.basic,
    useTheme().bg.scrim,
    useStyledTheme().bg.scrim,
  ];
}

export const app = (
  <UIProvider
    themeConfig={{
      customTheme: {
        light: { bg: { scrim: "rgba(0,0,0,0.4)" } },
        // @ts-expect-error a color is text
        dark: { bg: { scrim: 0 } },
      },
    }}
  >
    <Scrim />
  </UIProvider>
);

export const incomplete = (
  <UIProvider
    // @ts-expect-error the app's own color has no default
    themeConfig={{ customTheme: { light: { role: { primary: "navy" } } } }}
  >
    <Scrim />
  </UIProvider>
);
