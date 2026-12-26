import type { Colors } from "./colors";
import { contrastRatio } from "./contrast";
import type { Theme } from "./types";

type ButtonColorName = keyof Colors["button"];

// Below this a color is hard to make out against the page: WCAG's minimum
// for large text and for the parts of a control.
const MIN_ON_PAGE_CONTRAST = 3;

/**
 * The color of a button color name where it is drawn on the page instead of
 * filled: the text and border of outlined and text variants, a selected tab.
 *
 * That is the fill itself while it can be made out against the page. A fill
 * that only works under its own text color, such as the light theme's
 * success green and warning yellow, gives way to the `role` color of the same
 * name, which is the shade meant for the page.
 */
export function onSurfaceColor(
  theme: Pick<Theme, "bg" | "role" | "button">,
  color: ButtonColorName,
): string {
  const fill = theme.button[color].bg;
  const roles: Partial<Record<ButtonColorName, string>> = theme.role;
  const role = roles[color];
  const contrast = contrastRatio(fill, theme.bg.basic);

  return role && contrast !== null && contrast < MIN_ON_PAGE_CONTRAST
    ? role
    : fill;
}
