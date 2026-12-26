import { useEffect, useRef, useState } from "react";

/** Where `scripts/example.mjs` puts the web build of `apps/ui`. */
const APP = "/ui-example/index.html";

/** Heights of the examples that need more room, also for what they open. */
const HEIGHTS: Record<string, number> = {
  Accordion: 300,
  ActionSheet: 400,
  AlertDialog: 320,
  BottomSheet: 360,
  Calendar: 460,
  ColorIconPicker: 420,
  DonutChart: 370,
  EditText: 260,
  Fab: 320,
  LineChart: 270,
  Menu: 240,
  OptionList: 340,
  ParallaxHeader: 400,
  PinchZoom: 340,
  ReorderableList: 240,
  Select: 400,
};

/** The theme the page shows: the reader's choice, or the system's. */
function currentTheme() {
  const chosen = document.documentElement.dataset.theme;
  if (chosen) return chosen;
  const dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  return dark ? "dark" : "light";
}

/** The example of a component of `@crosstive/ui`, running in the page. */
export function UiExample({ component }: { component: string }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [src, setSrc] = useState<string>();
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setSrc(`${APP}?theme=${currentTheme()}#${component}`);
    const tell = () =>
      frame.current?.contentWindow?.postMessage(
        { theme: currentTheme() },
        window.location.origin,
      );
    const chosen = new MutationObserver(tell);
    chosen.observe(document.documentElement, {
      attributeFilter: ["data-theme"],
    });
    const system = window.matchMedia("(prefers-color-scheme: dark)");
    system.addEventListener("change", tell);
    return () => {
      chosen.disconnect();
      system.removeEventListener("change", tell);
    };
  }, [component]);

  return (
    <div className="ui-example" aria-busy={!ready}>
      {ready ? null : <p>Starting the example…</p>}
      <iframe
        ref={frame}
        src={src}
        style={{ height: HEIGHTS[component] ?? 200 }}
        title={`${component}, running`}
        loading="lazy"
        onLoad={() => src && setReady(true)}
      />
    </div>
  );
}
