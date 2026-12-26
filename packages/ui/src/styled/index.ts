export { css, type CssResult } from "./css";
export { styled } from "./styled";
export { ThemeProvider, useTheme, type ThemeProviderProps } from "./theme";
export type {
  AttrsFunction,
  Interpolation,
  InterpolationValue,
  StyledComponent,
  StyledComponentProps,
  StyledFactory,
  StyleObject,
} from "./types";
// `export *`, so an app can add its colors with `declare module`.
export * from "../theme/types";
