/**
 * @jest-environment jsdom
 */
// This file runs in jsdom; the project `lib` has no DOM types.
/// <reference lib="dom" />
import React, { act, cloneElement, type ReactElement } from "react";
import { createRoot } from "react-dom/client";

// Render through react-native-web, as a web build does.
jest.mock("react-native", () => {
  Object.defineProperty(globalThis, "matchMedia", {
    value: () => ({
      matches: false,
      addEventListener: () => undefined,
      addListener: () => undefined,
      removeEventListener: () => undefined,
      removeListener: () => undefined,
    }),
  });

  return jest.requireActual("react-native-web");
});

import { ThemeProvider } from "../../test/ThemeProvider";
import { Button } from "../components/Button/Button";
import { Card } from "../components/Card/Card";
import { CustomPressable } from "../components/CustomPressable/CustomPressable";
import { IconButton } from "../components/IconButton/IconButton";
import type { LinkableProps } from "./link";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

// What `<Link asChild>` of `@crosstive/router` does to its child.
const linked = (child: ReactElement, onPress: () => void): ReactElement =>
  cloneElement(child as ReactElement<LinkableProps & { onPress: () => void }>, {
    href: "/items/42",
    onPress,
    role: "link",
  });

describe("a component inside a link", () => {
  beforeAll(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  });

  it.each([
    ["Button", <Button key="b" text="Open" />],
    ["IconButton", <IconButton icon="Plus" key="i" />],
    ["Card", <Card key="c" />],
    ["CustomPressable", <CustomPressable key="p" />],
  ])("%s is an <a> with the address", (_name, child) => {
    const onPress = jest.fn();
    const container = document.body.appendChild(document.createElement("div"));
    const root = createRoot(container);

    act(() =>
      root.render(<ThemeProvider>{linked(child, onPress)}</ThemeProvider>),
    );
    const anchor = container.querySelector("a");
    expect(anchor?.getAttribute("href")).toBe("/items/42");
    // A link by itself: an `<a>` needs no role, and must not say "button".
    expect(container.querySelector("[role=button]")).toBeNull();

    act(() => anchor?.click());
    expect(onPress).toHaveBeenCalledTimes(1);

    act(() => root.unmount());
    container.remove();
  });

  it.each([
    ["Button", <Button disabled key="b" text="Open" />],
    ["Button that loads", <Button key="l" loading text="Open" />],
    ["IconButton", <IconButton disabled icon="Plus" key="i" />],
    ["CustomPressable", <CustomPressable disabled key="p" />],
  ])("%s has no address while it takes no press", (_name, child) => {
    const container = document.body.appendChild(document.createElement("div"));
    const root = createRoot(container);

    act(() =>
      root.render(<ThemeProvider>{linked(child, jest.fn())}</ThemeProvider>),
    );
    expect(container.firstElementChild).not.toBeNull();
    expect(container.querySelector("[href]")).toBeNull();

    act(() => root.unmount());
    container.remove();
  });
});
