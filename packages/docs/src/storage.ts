/**
 * Keeps a display choice for the next page. `index.html` reads these before
 * the first paint, so a page never shows the wrong theme or width first.
 */
export function remember(
  key: "theme" | "sidebar" | "sidebar-width",
  value: string,
) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // A browser that blocks storage keeps the choice for this page only.
  }
}
