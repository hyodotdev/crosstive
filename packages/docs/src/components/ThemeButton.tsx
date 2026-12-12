import { useEffect, useState } from "react";

import { remember } from "../storage";
import { Icon } from "./Icon";

const THEMES = ["system", "light", "dark"] as const;
type Theme = (typeof THEMES)[number];

/** Steps through the system's colors, light, and dark. */
export function ThemeButton() {
  const [theme, setTheme] = useState<Theme>("system");
  useEffect(() => {
    const chosen = document.documentElement.dataset.theme as Theme | undefined;
    if (chosen && THEMES.includes(chosen)) setTheme(chosen);
  }, []);
  const label = `Theme: ${theme}`;
  return (
    <button
      type="button"
      className="icon-button theme-button"
      aria-label={label}
      title={label}
      onClick={() => {
        const next = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
        document.documentElement.dataset.theme = next;
        remember("theme", next);
        setTheme(next);
      }}
    >
      <Icon name={theme} />
    </button>
  );
}
