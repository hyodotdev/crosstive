import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import { Animated } from "react-native";
import { createComponent } from "../../../test/testUtils";
import { useReduceMotion } from "../../hooks/useReduceMotion";
import { RadioButton } from "./RadioButton";

jest.mock("../../hooks/useReduceMotion", () => ({
  useReduceMotion: jest.fn(() => false),
}));

let timing: jest.SpyInstance;
const pulseCount = (): number =>
  timing.mock.calls.filter(([, config]) => config.toValue === 1.12).length;

afterEach(() => timing.mockRestore());

describe("RadioButton selection feedback", () => {
  beforeEach(() => {
    timing = jest.spyOn(Animated, "timing");
    jest.mocked(useReduceMotion).mockReturnValue(false);
  });
  it("confirms only a newly selected mark and keeps the row accessible", () => {
    const make = (selected: boolean): React.ReactElement =>
      createComponent(
        <RadioButton selected={selected} label="Option" testID="option" />,
      );
    const screen = render(make(false));
    expect(pulseCount()).toBe(0);
    screen.rerender(make(true));
    expect(pulseCount()).toBe(1);
    expect(screen.getByTestId("option").props.accessibilityState.checked).toBe(
      true,
    );
    screen.rerender(make(true));
    screen.rerender(make(false));
    expect(pulseCount()).toBe(1);
    expect(screen.getByTestId("circle-option")).toHaveStyle({ opacity: 0 });
  });
  it.each(["system", "disabled", "opt-out"] as const)(
    "keeps the selection instant for %s",
    (reason) => {
      jest.mocked(useReduceMotion).mockReturnValue(reason === "system");
      const onPress = jest.fn();
      const make = (selected: boolean): React.ReactElement =>
        createComponent(
          <RadioButton
            selected={selected}
            disabled={reason === "disabled"}
            selectionAnimation={reason !== "opt-out"}
            onPress={onPress}
            label="Option"
            testID="option"
          />,
        );
      const screen = render(make(false));
      screen.rerender(make(true));
      expect(pulseCount()).toBe(0);
      expect(screen.getByTestId("circle-option")).toHaveStyle({ opacity: 1 });
      if (reason === "disabled") {
        fireEvent.press(screen.getByTestId("option"));
        expect(onPress).not.toHaveBeenCalled();
      }
    },
  );
});
