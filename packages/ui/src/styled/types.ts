import type {
  ComponentProps,
  ComponentPropsWithRef,
  ComponentType,
} from "react";
import type {
  ColorValue,
  ImageStyle,
  StyleProp,
  TextStyle,
  ViewStyle,
} from "react-native";

import type { Theme } from "../theme/types";

/** Any style property of React Native, for a view, a text, or an image. */
export type StyleObject = ViewStyle & TextStyle & ImageStyle;

export type StyleValue = StyleProp<StyleObject>;

/** Styles made with `StyleSheet.create`, by name. */
export type CompiledStyles = Record<string, StyleObject>;

/**
 * Props of a component including its `ref`, which `ComponentProps` leaves out
 * for classes. React Native's own components are classes in its older types.
 */
type PropsAndRef<C extends ComponentType<any>> =
  "ref" extends keyof ComponentProps<C>
    ? ComponentProps<C>
    : ComponentPropsWithRef<C>;

/**
 * The props of a styled component: those of what it draws, the ones its
 * template adds, and `as`, which draws another component with the same style.
 * What `attrs` gives becomes optional.
 */
export type StyledComponentProps<
  C extends ComponentType<any>,
  P = {},
  AttrsP = {},
> = Omit<PropsAndRef<C>, keyof P | keyof AttrsP> &
  P &
  Partial<AttrsP> & { as?: ComponentType<any> };

/**
 * What an interpolation gives: a value, which may be a `PlatformColor` or a
 * transform array, or whole declarations as a string, a style object, or a
 * `css` style. Falsy values add nothing.
 */
export type InterpolationValue =
  StyleValue | ColorValue | ViewStyle["transform"] | string | number | boolean;

export type Interpolation<P = {}> = (
  props: P & { theme: Theme },
) => InterpolationValue;

/** Default props worked out from the props a component is given. */
export type AttrsFunction<P = {}> = (
  props: P & { theme: Theme },
  // `any`, because an interface is not assignable to Record<string, unknown>.
) => Partial<P> & Record<string, any>;

export type StyledComponent<
  C extends ComponentType<any>,
  P = {},
  AttrsP = {},
> = ComponentType<StyledComponentProps<C, P, AttrsP>> & {
  attrs<NewAttrs extends Record<string, unknown>>(
    attrs: NewAttrs | AttrsFunction<P & Partial<NewAttrs>>,
  ): StyledComponent<C, P, AttrsP & NewAttrs>;
};

/** Props on their way to a component, with the theme for the template. */
export type PropsWithTheme = Record<string, unknown> & { theme?: Theme };

export type DynamicPatchFunction = (
  props: PropsWithTheme,
) => StyleObject | null;

export type AttrsValue =
  | Record<string, unknown>
  | ((props: PropsWithTheme) => Record<string, unknown>);

/** What the Babel plugin or the runtime parser makes of a template. */
export interface StyleMetadata {
  compiledStyles?: CompiledStyles;
  styleKeys?: string[];
  getDynamicPatch?: DynamicPatchFunction;
  attrs?: AttrsValue;
  /** What is drawn in the end, so nested styled components are one wrapper. */
  target?: ComponentType<any>;
}

export interface ComponentWithMetadata {
  __crosstive_style__?: StyleMetadata;
}

/** What `styled(Component)` returns: a template tag. */
export interface StyledFactory<
  C extends ComponentType<any>,
  P = {},
  AttrsP = {},
> {
  /** @internal Called by the code the Babel plugin writes. */
  __withStyles(metadata: StyleMetadata): StyledComponent<C, P, AttrsP>;

  /** Props the component gets unless the caller passes them. */
  attrs<NewAttrs extends Record<string, unknown>>(
    attrs: NewAttrs | AttrsFunction<P & Partial<NewAttrs>>,
  ): StyledFactory<C, P, AttrsP & NewAttrs>;

  (
    strings: TemplateStringsArray,
    ...interpolations: Array<
      Interpolation<P & Partial<AttrsP>> | InterpolationValue
    >
  ): StyledComponent<C, P, AttrsP>;

  /** `styled(View)<{ $active: boolean }>`, with the props of the template. */
  <NewP = {}>(
    strings: TemplateStringsArray,
    ...interpolations: Array<
      Interpolation<NewP & Partial<AttrsP>> | InterpolationValue
    >
  ): StyledComponent<C, NewP, AttrsP>;
}
