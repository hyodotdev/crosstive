export type LinkableProps = {
  /**
   * What assistive technology calls it. `Link` of `@crosstive/router` sets
   * `link` with `asChild`.
   */
  role?: "button" | "link";
  /**
   * The address it opens on the web, where it becomes an `<a>`. It needs an
   * `onPress` too: `Link` of `@crosstive/router` sets both with `asChild`.
   */
  href?: string;
};

/**
 * The same for a host view. React Native's touchables drop `role` on iOS and
 * Android, so it goes in as `accessibilityRole`.
 */
export function linkProps({
  role = "button",
  href,
  disabled = false,
}: LinkableProps & {
  /** A browser follows the address of an `<a>`, also when it takes no press. */
  disabled?: boolean;
}): {
  accessibilityRole: "button" | "link";
  href?: string;
} {
  return {
    accessibilityRole: role,
    ...(href !== undefined && !disabled && { href }),
  };
}
