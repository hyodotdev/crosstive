import { createRef } from "react";
import { Animated, Text } from "react-native";
import { act, render } from "@testing-library/react-native";

import { useReduceMotion } from "../../hooks/useReduceMotion";
import {
  SELECTION_FEEDBACK_PEAK_SCALE,
  SelectionFeedback,
  type SelectionFeedbackHandle,
} from "./SelectionFeedback";

jest.mock("../../hooks/useReduceMotion", () => ({
  useReduceMotion: jest.fn(() => false),
}));

let timing: jest.SpyInstance;

beforeEach(() => {
  jest.mocked(useReduceMotion).mockReturnValue(false);
  timing = jest.spyOn(Animated, "timing");
});

afterEach(() => timing.mockRestore());

describe("SelectionFeedback", () => {
  it("stays still on mount, rerenders and unchanged selections", () => {
    const screen = render(
      <SelectionFeedback selection="mint" testID="feedback">
        <Text>Selected color</Text>
      </SelectionFeedback>,
    );
    screen.rerender(
      <SelectionFeedback selection="mint" testID="feedback">
        <Text>Updated copy</Text>
      </SelectionFeedback>,
    );

    expect(timing).not.toHaveBeenCalled();
    expect(screen.getByText("Updated copy")).toBeTruthy();
    expect(screen.getByTestId("feedback")).toHaveStyle({
      transform: [{ scale: 1 }],
    });
  });

  it("grows once for a changed selection and settles", () => {
    const screen = render(
      <SelectionFeedback selection={0} testID="feedback" />,
    );
    screen.rerender(<SelectionFeedback selection={1} testID="feedback" />);

    expect(timing).toHaveBeenCalledTimes(1);
    expect(timing.mock.calls[0][1]).toMatchObject({
      toValue: SELECTION_FEEDBACK_PEAK_SCALE,
      duration: 100,
    });

    act(() => jest.runAllTimers());
    expect(screen.getByTestId("feedback")).toHaveStyle({
      transform: [{ scale: 1 }],
    });
  });

  it("starts over when the selection changes again", () => {
    const stop = jest.spyOn(Animated.Value.prototype, "stopAnimation");
    const screen = render(<SelectionFeedback selection={0} />);
    screen.rerender(<SelectionFeedback selection={1} />);
    const stopped = stop.mock.calls.length;
    screen.rerender(<SelectionFeedback selection={2} />);

    expect(stop.mock.calls.length).toBeGreaterThan(stopped);
    expect(timing).toHaveBeenCalledTimes(2);
    stop.mockRestore();
  });

  it("does not play for an item that is no longer selected", () => {
    const screen = render(<SelectionFeedback selection="mint" />);
    screen.rerender(<SelectionFeedback active={false} selection="blue" />);

    expect(timing).not.toHaveBeenCalled();
  });

  it.each([
    [true, undefined],
    [true, false],
    [false, true],
  ])("stays still with system %s and reducedMotion %s", (system, prop) => {
    jest.mocked(useReduceMotion).mockReturnValue(system);
    const ref = createRef<SelectionFeedbackHandle>();
    const screen = render(
      <SelectionFeedback ref={ref} reducedMotion={prop} selection={0} />,
    );
    screen.rerender(
      <SelectionFeedback ref={ref} reducedMotion={prop} selection={1} />,
    );
    act(() => ref.current?.play());

    expect(timing).not.toHaveBeenCalled();
  });

  it("plays from its ref, and not on mount", () => {
    const ref = createRef<SelectionFeedbackHandle>();
    render(<SelectionFeedback ref={ref} variant="pop" />);
    expect(timing).not.toHaveBeenCalled();

    act(() => ref.current?.play());
    act(() => ref.current?.play());
    expect(timing).toHaveBeenCalledTimes(2);
  });
});
