/**
 * @jest-environment jsdom
 */
// This file runs in jsdom; the project `lib` has no DOM types.
/// <reference lib="dom" />
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";

// Render through react-native-web, as a web build does.
jest.mock("react-native", () => jest.requireActual("react-native-web"));

import { EditText } from "./EditText";
import { TimePicker } from "../TimePicker/TimePicker";
import { ThemeProvider } from "../../../test/ThemeProvider";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const fields: [string, ReactElement][] = [
  ["one line", <EditText key="1" label="Name" />],
  ["several lines", <EditText key="2" label="Text" multiline />],
  ["a time", <TimePicker key="3" value={new Date(2026, 0, 1, 9, 30)} />],
];

describe("[EditText] web", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it.each(fields)(
    "shows the focus with its border alone: %s",
    (_name, field) => {
      act(() => root.render(<ThemeProvider>{field}</ThemeProvider>));
      const inputs = container.querySelectorAll("input, textarea");
      expect(inputs.length).toBeGreaterThan(0);
      for (const input of inputs) {
        expect(getComputedStyle(input).outlineStyle).toBe("none");
      }
    },
  );
});
