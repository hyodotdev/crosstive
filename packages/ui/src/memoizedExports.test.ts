import * as ui from ".";
import { Accordion } from "./components/Accordion/Accordion";
import { Calendar } from "./components/Calendar/Calendar";
import { AccordionItem } from "./components/Accordion/AccordionItem";

const entries = { ...ui, Accordion, Calendar };

const MEMO = Symbol.for("react.memo");

// The components that are rendered many times on a screen, or that sit below
// a parent that renders often. Each skips a render when its props are the
// same, which only holds for the export an application imports.
const MEMOIZED = [
  "Accordion",
  "Button",
  "Calendar",
  "Checkbox",
  "CustomPressable",
  "EditText",
  "Hr",
  "IconButton",
  "LoadingIndicator",
  "RadioButton",
  "RadioGroup",
  "Rating",
  "SegmentedControl",
  "SwitchToggle",
  "TimePicker",
] as const;

// The ones whose inner function has another name than the export.
const NAMED = [
  "Accordion",
  "Button",
  "Checkbox",
  "CustomPressable",
  "EditText",
  "IconButton",
  "LoadingIndicator",
  "RadioButton",
  "Rating",
  "SwitchToggle",
] as const;

/** The name React DevTools and a component stack show for a memoized component. */
function shownName(component: unknown): string | undefined {
  if (
    typeof component !== "object" ||
    component === null ||
    !("type" in component)
  ) {
    return undefined;
  }

  const { type } = component;

  return (typeof type === "function" || typeof type === "object") &&
    type !== null &&
    "displayName" in type &&
    typeof type.displayName === "string"
    ? type.displayName
    : undefined;
}

describe("memoized exports", () => {
  it.each(MEMOIZED)("%s is memoized in the package entry", (name) => {
    expect(entries[name]).toMatchObject({ $$typeof: MEMO });
  });

  it.each(NAMED)("%s is shown under its own name", (name) => {
    expect(shownName(entries[name])).toBe(name);
  });

  it("memoizes the rows of an accordion", () => {
    expect(AccordionItem).toMatchObject({ $$typeof: MEMO });
    expect(shownName(AccordionItem)).toBe("AccordionItem");
  });
});
