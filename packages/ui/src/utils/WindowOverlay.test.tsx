import React from "react";
import { AccessibilityInfo, Keyboard, Modal, StyleSheet } from "react-native";
import { act, render, type RenderAPI } from "@testing-library/react-native";
import { FullWindowOverlay } from "react-native-screens";

import { createComponent } from "../../test/testUtils";
import {
  AlertDialog,
  type AlertDialogContext,
} from "../components/AlertDialog/AlertDialog";
import Snackbar, {
  type SnackbarContext,
} from "../components/Snackbar/Snackbar";

const overlays = (view: RenderAPI) =>
  view.UNSAFE_queryAllByType(FullWindowOverlay);
const hidden = { includeHiddenElements: true };

describe("above a native modal on iOS", () => {
  it("draws the snackbar, and leaves the screen to a screen reader", () => {
    const announce = jest.spyOn(AccessibilityInfo, "announceForAccessibility");
    const ref = React.createRef<SnackbarContext>();
    const view = render(createComponent(<Snackbar ref={ref} />));
    expect(overlays(view)).toHaveLength(0);

    act(() => ref.current?.open({ text: "Could not save" }));

    const [overlay] = overlays(view);
    expect(overlay.props.unstable_accessibilityContainerViewIsModal).toBe(
      false,
    );
    expect(view.getByText("Could not save")).toBeTruthy();
    expect(announce).toHaveBeenCalledWith("Could not save");
  });

  it("draws the dialog, fades it out, and removes it", () => {
    const dismiss = jest.spyOn(Keyboard, "dismiss");
    const ref = React.createRef<AlertDialogContext>();
    const view = render(createComponent(<AlertDialog ref={ref} />));
    expect(overlays(view)).toHaveLength(0);

    act(() => ref.current?.open({ title: "Discard?" }));

    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(view.UNSAFE_queryAllByType(Modal)).toHaveLength(0);
    const layer = () => overlays(view)[0].props.children.props;
    expect(
      overlays(view)[0].props.unstable_accessibilityContainerViewIsModal,
    ).toBe(true);
    expect(StyleSheet.flatten(layer().style).pointerEvents).toBe("auto");

    act(() => ref.current?.close());
    // What is behind can be used while the dialog leaves.
    expect(StyleSheet.flatten(layer().style).pointerEvents).toBe("none");
    expect(dismiss).toHaveBeenCalledTimes(1);

    act(() => jest.runAllTimers());
    expect(view.queryByText("Discard?", hidden)).toBeNull();
    expect(overlays(view)).toHaveLength(0);
  });

  it("opens again while it leaves", () => {
    const ref = React.createRef<AlertDialogContext>();
    const view = render(createComponent(<AlertDialog ref={ref} />));
    act(() => ref.current?.open({ title: "First" }));
    act(() => ref.current?.close());
    act(() => jest.advanceTimersByTime(100));
    act(() => ref.current?.open({ title: "Second" }));
    act(() => jest.runAllTimers());

    expect(view.getByText("Second")).toBeTruthy();
  });

  it("uses a modal in an app without react-native-screens", () => {
    jest.isolateModules(() => {
      jest.doMock("react-native-screens", () => {
        throw new Error("Cannot find module");
      });
      const { WindowOverlay } =
        jest.requireActual<typeof import("./WindowOverlay")>("./WindowOverlay");
      expect(WindowOverlay).toBeNull();
    });
  });
});
