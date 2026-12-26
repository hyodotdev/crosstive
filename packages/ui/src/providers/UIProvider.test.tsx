import { SafeAreaProvider } from "react-native-safe-area-context";
import { memo, type ReactElement } from "react";
import { Appearance, StyleSheet, Text } from "react-native";
import { act, render, screen } from "@testing-library/react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Typography } from "../components/Typography/Typography";
import { UIProvider, useUI } from "./UIProvider";

it("draws text in the given font", () => {
  render(
    <UIProvider font={{ body: { normal: "Brand", bold: "Brand-Bold" } }}>
      <Typography.Body1 testID="body">Body</Typography.Body1>
      <Typography.Heading1 testID="heading">Heading</Typography.Heading1>
    </UIProvider>,
  );
  const familyOf = (testID: string) =>
    StyleSheet.flatten(screen.getByTestId(testID).props.style).fontFamily;

  expect(familyOf("body")).toBe("Brand");
  expect(familyOf("heading")).toBe("Brand-Bold");
});

it("says what is missing when useUI has no provider", () => {
  const error = jest.spyOn(console, "error").mockImplementation();
  const Reader = () => <Text>{String(useUI().themeType)}</Text>;

  expect(() => render(<Reader />)).toThrow("Wrap the app in <UIProvider>");
  error.mockRestore();
});

describe("UIProvider safe area", () => {
  function Insets(): ReactElement {
    const { top, bottom } = useSafeAreaInsets();

    return <Text testID="insets">{`${top}/${bottom}`}</Text>;
  }

  it("mounts children before the native view reports insets", () => {
    render(
      <UIProvider>
        <Insets />
      </UIProvider>,
    );

    expect(screen.getByTestId("insets")).toHaveTextContent("47/34");
  });
});

describe("UIProvider render stability", () => {
  type Reading = ReturnType<typeof useUI>;

  const readings: Reading[] = [];

  // Renders only when its own inputs change: each reading is a render the
  // context caused.
  const Reader = memo(function Reader(): ReactElement {
    readings.push(useUI());

    return <Text>reader</Text>;
  });

  const reader = <Reader />;

  beforeEach(() => {
    readings.length = 0;
  });

  it("does not re-render readers when the provider renders again", () => {
    render(<UIProvider>{reader}</UIProvider>);
    screen.rerender(<UIProvider>{reader}</UIProvider>);
    screen.rerender(<UIProvider>{reader}</UIProvider>);

    expect(readings).toHaveLength(1);
  });

  it("keeps snackbar and alertDialog stable across a theme change", () => {
    render(<UIProvider>{reader}</UIProvider>);

    const { snackbar, alertDialog, changeThemeType } = readings[0];

    act(() => changeThemeType("dark"));

    const latest = readings[readings.length - 1];

    expect(latest.themeType).toBe("dark");
    expect(latest.snackbar).toBe(snackbar);
    expect(latest.alertDialog).toBe(alertDialog);
  });

  it("opens and closes the snackbar and the alert dialog through the context", () => {
    jest.useFakeTimers();
    render(<UIProvider>{reader}</UIProvider>);

    const { snackbar, alertDialog } = readings[0];

    act(() => snackbar.open({ text: "Saved" }));
    expect(screen.getByText("Saved")).toBeTruthy();

    act(() => {
      snackbar.close();
      jest.runAllTimers();
    });

    act(() => alertDialog.open({ title: "Delete the project?" }));
    expect(
      screen.getByText("Delete the project?", { includeHiddenElements: true }),
    ).toBeTruthy();

    act(() => alertDialog.close());
    act(() => jest.runAllTimers());
    expect(
      screen.queryByText("Delete the project?", {
        includeHiddenElements: true,
      }),
    ).toBeNull();

    jest.useRealTimers();
  });
});

describe("UIProvider and what the system draws", () => {
  let current: ReturnType<typeof useUI>;
  function Reader(): ReactElement {
    current = useUI();
    return <Text>reader</Text>;
  }
  let setColorScheme: jest.SpyInstance;

  beforeEach(() => {
    setColorScheme = jest
      .spyOn(Appearance, "setColorScheme")
      .mockImplementation();
  });
  afterEach(() => setColorScheme.mockRestore());

  it("leaves the system's scheme alone while the app follows it", () => {
    render(
      <UIProvider>
        <Reader />
      </UIProvider>,
    );

    expect(setColorScheme).not.toHaveBeenCalled();
  });

  it("gives the clock and the keyboard the theme the app chose", () => {
    render(
      <UIProvider themeConfig={{ initialThemeType: "dark" }}>
        <Reader />
      </UIProvider>,
    );
    expect(setColorScheme).toHaveBeenLastCalledWith("dark");

    act(() => current.changeThemeType("light"));
    expect(setColorScheme).toHaveBeenLastCalledWith("light");
  });

  it("gives the scheme back when the app follows the system again", () => {
    render(
      <UIProvider themeConfig={{ initialThemeType: "dark" }}>
        <Reader />
      </UIProvider>,
    );
    screen.rerender(
      <UIProvider>
        <Reader />
      </UIProvider>,
    );

    expect(setColorScheme).toHaveBeenLastCalledWith("auto");
  });

  it("adds nothing to the layout of a part of the app", () => {
    const { toJSON, UNSAFE_getAllByType } = render(
      <UIProvider>
        <UIProvider themeConfig={{ initialThemeType: "dark" }}>
          <Reader />
        </UIProvider>
      </UIProvider>,
    );

    expect(UNSAFE_getAllByType(SafeAreaProvider)).toHaveLength(1);
    // A view in the flow would take a `gap` of its parent.
    const views = [toJSON()].flat().flatMap((node) => node?.children ?? []);
    for (const view of views) {
      if (typeof view === "string" || view.type === "Text") continue;
      expect(StyleSheet.flatten(view.props.style)).toMatchObject({
        position: "absolute",
      });
    }
  });

  it("does not tell the system the theme of a part of the app", () => {
    render(
      <UIProvider>
        <UIProvider themeConfig={{ initialThemeType: "dark" }}>
          <Reader />
        </UIProvider>
      </UIProvider>,
    );

    expect(current.themeType).toBe("dark");
    expect(setColorScheme).not.toHaveBeenCalled();
  });
});
