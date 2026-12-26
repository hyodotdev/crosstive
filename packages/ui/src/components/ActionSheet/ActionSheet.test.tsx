import { ActionSheetIOS, Keyboard, Platform, Text } from "react-native";
import { act, fireEvent, render, screen } from "@testing-library/react-native";

import { UIProvider, useUI, type UIContext } from "../../providers/UIProvider";

let ui: UIContext;

function Reader() {
  ui = useUI();
  return <Text>reader</Text>;
}

const show = (themeType: "light" | "dark" = "light") =>
  render(
    <UIProvider themeConfig={{ initialThemeType: themeType }}>
      <Reader />
    </UIProvider>,
  );

const actions = () => ({
  edit: jest.fn(),
  remove: jest.fn(),
  cancel: jest.fn(),
});

const open = (on: ReturnType<typeof actions>) =>
  act(() =>
    ui.actionSheet.open({
      title: "Photo",
      message: "Taken today",
      items: [
        { text: "Edit", onPress: on.edit },
        { text: "Move", disabled: true },
        { text: "Delete", destructive: true, onPress: on.remove },
      ],
      onCancel: on.cancel,
    }),
  );

afterEach(() => jest.restoreAllMocks());

describe("on iOS", () => {
  it("shows the system sheet in the theme of the app", () => {
    const system = jest
      .spyOn(ActionSheetIOS, "showActionSheetWithOptions")
      .mockImplementation();
    const on = actions();
    show("dark");
    open(on);

    const [options, choose] = system.mock.calls[0];
    expect(options).toEqual({
      title: "Photo",
      message: "Taken today",
      options: ["Edit", "Move", "Delete", "Cancel"],
      cancelButtonIndex: 3,
      destructiveButtonIndex: [2],
      disabledButtonIndices: [1],
      userInterfaceStyle: "dark",
    });

    choose(2);
    expect(on.remove).toHaveBeenCalledTimes(1);
    expect(on.cancel).not.toHaveBeenCalled();
    choose(3);
    expect(on.cancel).toHaveBeenCalledTimes(1);
  });
});

describe("on Android", () => {
  beforeEach(() => jest.replaceProperty(Platform, "OS", "android"));

  it("lists the actions and puts the keyboard away", () => {
    const dismiss = jest.spyOn(Keyboard, "dismiss");
    show();
    open(actions());

    expect(dismiss).toHaveBeenCalled();
    expect(screen.getByText("Photo")).toBeTruthy();
    expect(screen.getByText("Taken today")).toBeTruthy();
    expect(
      screen
        .getAllByRole("menuitem")
        .map((row) => row.props.accessibilityLabel),
    ).toEqual(["Edit", "Move", "Delete", "Cancel"]);
  });

  it("runs one action, after the sheet has closed", () => {
    const on = actions();
    show();
    open(on);
    const remove = screen.getByText("Delete");
    fireEvent.press(remove);
    fireEvent.press(remove);

    expect(on.remove).not.toHaveBeenCalled();
    expect(screen.queryByText("Delete")).toBeNull();

    act(() => jest.runAllTimers());
    expect(on.remove).toHaveBeenCalledTimes(1);
    expect(on.cancel).not.toHaveBeenCalled();
  });

  it("does not run a disabled action", () => {
    show();
    open(actions());
    fireEvent.press(screen.getByText("Move"));

    expect(screen.getByText("Move")).toBeTruthy();
  });

  it.each(["action-sheet-cancel", "action-sheet-backdrop"])(
    "reports a cancel from %s",
    (testID) => {
      const on = actions();
      show();
      open(on);
      fireEvent.press(
        screen.getByTestId(testID, { includeHiddenElements: true }),
      );
      act(() => jest.runAllTimers());

      expect(on.cancel).toHaveBeenCalledTimes(1);
      expect(on.edit).not.toHaveBeenCalled();
    },
  );

  it("shows nothing without actions", () => {
    show();
    act(() => ui.actionSheet.open({ title: "Photo", items: [] }));

    expect(screen.queryByText("Photo")).toBeNull();
  });
});
