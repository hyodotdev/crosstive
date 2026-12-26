import React, { useEffect, useLayoutEffect, type ReactElement } from "react";
import { StyleSheet, Text } from "react-native";
import { act, render, screen } from "@testing-library/react-native";

import { UIProvider, useUI } from "./UIProvider";
import { light } from "../theme/colors";

type Reading = ReturnType<typeof useUI>;

let reading: Reading;

function Reader(): ReactElement {
  reading = useUI();

  return <Text>reader</Text>;
}

const surfaceColor = (): unknown =>
  StyleSheet.flatten(screen.getByTestId("snackbar-container").props.style)
    .backgroundColor;

describe("UIProvider snackbarConfig", () => {
  it("uses its options as the defaults of every open()", () => {
    render(
      <UIProvider snackbarConfig={{ color: "danger", actionText: "OK" }}>
        <Reader />
      </UIProvider>,
    );

    act(() => reading.snackbar.open({ text: "Could not save" }));

    expect(screen.getByText("Could not save")).toBeTruthy();
    expect(surfaceColor()).toBe(light.button.danger.bg);
    expect(screen.getByRole("button", { name: "OK" })).toBeTruthy();
  });

  it("lets an option of open() replace the default of the same name", () => {
    render(
      <UIProvider snackbarConfig={{ color: "danger" }}>
        <Reader />
      </UIProvider>,
    );

    act(() => reading.snackbar.open({ color: "success", text: "Saved" }));

    expect(surfaceColor()).toBe(light.button.success.bg);
  });

  it("applies the default timer", () => {
    render(
      <UIProvider snackbarConfig={{ timer: 500 }}>
        <Reader />
      </UIProvider>,
    );

    act(() => reading.snackbar.open({ text: "Saved" }));
    act(() => jest.advanceTimersByTime(500));
    act(() => jest.advanceTimersByTime(300));

    expect(screen.queryByText("Saved")).toBeNull();
  });

  it("follows a change of the config without a new snackbar object", () => {
    render(
      <UIProvider snackbarConfig={{ color: "danger" }}>
        <Reader />
      </UIProvider>,
    );
    const { snackbar } = reading;

    screen.rerender(
      <UIProvider snackbarConfig={{ color: "info" }}>
        <Reader />
      </UIProvider>,
    );

    expect(reading.snackbar).toBe(snackbar);

    act(() => snackbar.open({ text: "Updated" }));

    expect(surfaceColor()).toBe(light.button.info.bg);
  });

  it.each([
    ["an effect", useEffect],
    ["a layout effect", useLayoutEffect],
  ])(
    "gives the new config to a child that opens from %s in the same commit",
    (_name, useChildEffect) => {
      function Opener({ text }: { text?: string }): ReactElement {
        const { snackbar } = useUI();

        // It runs before the effects of the provider above it.
        useChildEffect(() => {
          if (text) snackbar.open({ text });
        }, [snackbar, text]);

        return <Text>opener</Text>;
      }

      render(
        <UIProvider snackbarConfig={{ color: "danger" }}>
          <Opener />
        </UIProvider>,
      );

      // One commit changes the config and makes the child open.
      screen.rerender(
        <UIProvider snackbarConfig={{ color: "success" }}>
          <Opener text="Saved" />
        </UIProvider>,
      );

      expect(screen.getByText("Saved")).toBeTruthy();
      expect(surfaceColor()).toBe(light.button.success.bg);
    },
  );

  it("shows the theme defaults without a config", () => {
    render(
      <UIProvider>
        <Reader />
      </UIProvider>,
    );

    act(() => reading.snackbar.open({ text: "Saved" }));

    expect(surfaceColor()).toBe(light.button.primary.bg);
  });
});
