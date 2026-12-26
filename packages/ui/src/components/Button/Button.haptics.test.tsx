import { Haptics } from "@crosstive/haptics";
import { fireEvent, render, screen } from "@testing-library/react-native";

import { createComponent } from "../../../test/testUtils";
import { IconButton } from "../IconButton/IconButton";
import { Button } from "./Button";

describe.each([
  [
    "Button",
    (onPress: () => void, hapticFeedback?: "light") => (
      <Button
        hapticFeedback={hapticFeedback}
        onPress={onPress}
        testID="target"
        text="Save"
      />
    ),
  ],
  [
    "IconButton",
    (onPress: () => void, hapticFeedback?: "light") => (
      <IconButton
        hapticFeedback={hapticFeedback}
        icon="Plus"
        onPress={onPress}
        testID="target"
      />
    ),
  ],
])("[%s] hapticFeedback", (_name, target) => {
  it("plays the impact after onPress runs", () => {
    const order: string[] = [];

    jest.mocked(Haptics.impact).mockImplementationOnce(() => {
      order.push("haptic");
    });
    render(createComponent(target(() => order.push("press"), "light")));
    fireEvent.press(screen.getByTestId("target"));

    expect(order).toEqual(["press", "haptic"]);
    expect(Haptics.impact).toHaveBeenCalledWith("light");
  });

  it("stays silent without hapticFeedback", () => {
    render(createComponent(target(jest.fn())));
    fireEvent.press(screen.getByTestId("target"));

    expect(Haptics.impact).not.toHaveBeenCalled();
  });
});
