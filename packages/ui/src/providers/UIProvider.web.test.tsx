import { act } from "react";
import { createRoot } from "react-dom/client";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { UIProvider } from "./UIProvider";

describe("UIProvider in a browser", () => {
  it("loads the icon font before the first icon", async () => {
    const load = jest.fn(() => Promise.reject(new Error("offline")));
    Object.defineProperty(document, "fonts", {
      configurable: true,
      value: { load },
    });
    const root = createRoot(document.createElement("div"));

    await act(async () =>
      root.render(
        <SafeAreaProvider>
          <UIProvider>
            <></>
          </UIProvider>
        </SafeAreaProvider>,
      ),
    );

    expect(load).toHaveBeenCalledWith('1em "CrosstiveIcons"');
    act(() => root.unmount());
  });
});
