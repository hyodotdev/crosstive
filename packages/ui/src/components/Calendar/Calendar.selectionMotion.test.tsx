import React from "react";
import { fireEvent, render, within } from "@testing-library/react-native";
import { Animated } from "react-native";
import { createComponent } from "../../../test/testUtils";
import { useReduceMotion } from "../../hooks/useReduceMotion";
import { Calendar } from "./Calendar";

jest.mock("../../hooks/useReduceMotion", () => ({
  useReduceMotion: jest.fn(() => false),
}));

let timing: jest.SpyInstance;
const pulseCount = (): number =>
  timing.mock.calls.filter(([, config]) => config.toValue === 1.12).length;

afterEach(() => timing.mockRestore());
const today = new Date(2026, 7, 24, 12);

describe("Calendar deliberate selection motion", () => {
  beforeEach(() => {
    timing = jest.spyOn(Animated, "timing");
    jest.mocked(useReduceMotion).mockReturnValue(false);
  });
  it("keeps boundary-date feedback on the visible pager slot", () => {
    const screen = render(
      createComponent(
        <Calendar
          selectionAnimation
          fixedWeeks
          today={today}
          defaultMonth="2026-10"
          defaultValue="2026-10-01"
        />,
      ),
    );
    for (const month of ["2026-09", "2026-11"]) {
      const page = screen.UNSAFE_root.find(
        (node) =>
          node.props.testID === `calendar-page-${month}` &&
          node.props.chrome !== undefined,
      );
      expect(page.props.chrome.consumeSelectionFeedback).toBeUndefined();
    }
    const visible = within(screen.getByTestId("calendar-page-2026-10"));
    fireEvent.press(visible.getByTestId("calendar-day-2026-10-02"));
    expect(pulseCount()).toBe(1);
    fireEvent.press(visible.getByTestId("calendar-day-2026-10-02"));
    expect(pulseCount()).toBe(1);
    fireEvent.press(visible.getByTestId("calendar-day-2026-10-31"));
    expect(pulseCount()).toBe(2);
    expect(
      visible.getByTestId("calendar-day-2026-10-31").props.accessibilityState
        .selected,
    ).toBe(true);
  });
  it("animates changed presses once, including rapid cross-row choices", () => {
    const screen = render(
      createComponent(
        <Calendar
          selectionAnimation
          paging="none"
          today={today}
          defaultMonth="2026-08"
          defaultValue="2026-08-24"
        />,
      ),
    );
    expect(pulseCount()).toBe(0);
    fireEvent.press(screen.getByTestId("calendar-day-2026-08-25"));
    expect(pulseCount()).toBe(1);
    fireEvent.press(screen.getByTestId("calendar-day-2026-08-25"));
    expect(pulseCount()).toBe(1);
    fireEvent.press(screen.getByTestId("calendar-day-2026-08-10"));
    expect(pulseCount()).toBe(2);
    expect(
      screen.getByTestId("calendar-day-2026-08-10").props.accessibilityState
        .selected,
    ).toBe(true);
  });
  it("keeps controlled programmatic selection and rejected presses still", () => {
    const make = (value: string): React.ReactElement =>
      createComponent(
        <Calendar
          selectionAnimation
          paging="none"
          today={today}
          month="2026-08"
          value={value}
        />,
      );
    const screen = render(make("2026-08-24"));
    screen.rerender(make("2026-08-25"));
    expect(pulseCount()).toBe(0);
    fireEvent.press(screen.getByTestId("calendar-day-2026-08-10"));
    expect(pulseCount()).toBe(0);
    screen.rerender(make("2026-08-10"));
    expect(pulseCount()).toBe(0);
  });
  it("keeps default calendars and disabled dates still", () => {
    const screen = render(
      createComponent(
        <Calendar
          paging="none"
          today={today}
          defaultMonth="2026-08"
          disabledDates={["2026-08-10"]}
        />,
      ),
    );
    fireEvent.press(screen.getByTestId("calendar-day-2026-08-25"));
    fireEvent.press(screen.getByTestId("calendar-day-2026-08-10"));
    expect(pulseCount()).toBe(0);
  });
  it("honours native reduced motion while retaining the selected date", () => {
    jest.mocked(useReduceMotion).mockReturnValue(true);
    const screen = render(
      createComponent(
        <Calendar
          selectionAnimation
          paging="none"
          today={today}
          defaultMonth="2026-08"
        />,
      ),
    );
    fireEvent.press(screen.getByTestId("calendar-day-2026-08-25"));
    expect(pulseCount()).toBe(0);
    expect(
      screen.getByTestId("calendar-day-2026-08-25").props.accessibilityState
        .selected,
    ).toBe(true);
  });
  it("does not replay feedback after month navigation or a data refresh", () => {
    const make = (badgeText: string): React.ReactElement =>
      createComponent(
        <Calendar
          selectionAnimation
          today={today}
          defaultMonth="2026-08"
          markers={{ "2026-08-25": { badgeText } }}
        />,
      );
    const screen = render(make("1 entry"));
    fireEvent.press(screen.getByTestId("calendar-day-2026-08-25"));
    expect(pulseCount()).toBe(1);
    screen.rerender(make("2 entries"));
    fireEvent.press(screen.getByTestId("calendar-next"));
    fireEvent.press(screen.getByTestId("calendar-prev"));
    expect(pulseCount()).toBe(1);
  });
  it("ignores disabled presses even with selection motion enabled", () => {
    const screen = render(
      createComponent(
        <Calendar
          selectionAnimation
          today={today}
          defaultMonth="2026-08"
          disabledDates={["2026-08-10"]}
        />,
      ),
    );
    fireEvent.press(screen.getByTestId("calendar-day-2026-08-10"));
    expect(pulseCount()).toBe(0);
    expect(
      screen.getByTestId("calendar-day-2026-08-10").props.accessibilityState
        .selected,
    ).toBe(false);
  });
  it("confirms keyboard selection without animating focus movement", () => {
    const screen = render(
      createComponent(
        <Calendar
          selectionAnimation
          testID="calendar"
          today={today}
          defaultMonth="2026-08"
          defaultValue="2026-08-24"
        />,
      ),
    );
    fireEvent(screen.getByTestId("calendar"), "keyDown", { key: "ArrowRight" });
    expect(pulseCount()).toBe(0);
    fireEvent(screen.getByTestId("calendar"), "keyDown", { key: "Enter" });
    expect(pulseCount()).toBe(1);
    expect(
      screen.getByTestId("calendar-day-2026-08-25").props.accessibilityState
        .selected,
    ).toBe(true);
  });
});
