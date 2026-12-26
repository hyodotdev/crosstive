import { readdirSync } from "node:fs";
import path from "node:path";
import { TextEncoder } from "node:util";
import type { ComponentType, ReactElement } from "react";

// As `web/metro.config.js` of an app does it.
jest.mock("react-native-web/dist/cjs/exports/useColorScheme", () =>
  jest.requireActual<object>("../../core/src/web/useColorScheme"),
);
jest.mock("react-native-web/dist/cjs/exports/useWindowDimensions", () =>
  jest.requireActual<object>("../../core/src/web/useWindowDimensions"),
);

const EXAMPLES = path.join(__dirname, "../examples");
const names = readdirSync(EXAMPLES).map((file) => path.parse(file).name);

/** A window of this size in dark mode, or none, as on a server. */
function setWindow(size: { width: number; height: number } | null): void {
  Object.defineProperties(document.documentElement, {
    clientWidth: { configurable: true, value: size?.width ?? 0 },
    clientHeight: { configurable: true, value: size?.height ?? 0 },
  });
  window.matchMedia = (query) =>
    Object.assign(new EventTarget(), {
      matches: size !== null && query.includes("color-scheme: dark"),
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
    });
}

/** The examples as pages, loaded anew: the libraries read the window once. */
function load(): {
  renderToString: (element: ReactElement) => string;
  hydrateRoot: typeof import("react-dom/client").hydrateRoot;
  act: typeof import("react").act;
  pages: Map<string, ReactElement>;
} {
  let loaded: ReturnType<typeof load>;
  jest.isolateModules(() => {
    const { act } = require("react") as typeof import("react");
    const { GestureHandlerRootView } =
      require("react-native-gesture-handler") as typeof import("react-native-gesture-handler");
    const { UIProvider } =
      require("./providers/UIProvider") as typeof import("./providers/UIProvider");
    const pages = names.map((name) => {
      const { default: Example } = require(path.join(EXAMPLES, name)) as {
        default: ComponentType;
      };
      const page = (
        <GestureHandlerRootView>
          <UIProvider>
            <Example />
          </UIProvider>
        </GestureHandlerRootView>
      );
      return [name, page] as const;
    });
    loaded = {
      ...(require("react-dom/server.edge") as Pick<
        typeof loaded,
        "renderToString"
      >),
      ...(require("react-dom/client") as Pick<typeof loaded, "hydrateRoot">),
      act,
      pages: new Map(pages),
    };
  });
  return loaded!;
}

describe("a page that a server draws", () => {
  const html = new Map<string, string>();
  let browser: ReturnType<typeof load>;

  beforeAll(() => {
    Object.assign(globalThis, { TextEncoder });
    setWindow(null);
    // Without a DOM React Native for Web draws no portal.
    jest.doMock("react-dom", () => ({
      ...jest.requireActual<object>("react-dom"),
      createPortal: () => null,
    }));
    const server = load();
    for (const [name, page] of server.pages) {
      html.set(name, server.renderToString(page));
    }
    jest.dontMock("react-dom");
    setWindow({ width: 1280, height: 800 });
    browser = load();
  });

  it.each(names)("has %s, and the browser takes it over", async (name) => {
    const root = document.createElement("div");
    root.innerHTML = html.get(name)!;
    document.body.replaceChildren(root);
    expect(root.querySelectorAll("div").length).toBeGreaterThan(3);

    const errors: unknown[] = [];
    const logged = jest
      .spyOn(console, "error")
      .mockImplementation((...error) => void errors.push(error));
    const app = await browser.act(async () =>
      browser.hydrateRoot(root, browser.pages.get(name)!, {
        onRecoverableError: (error) => void errors.push(error),
      }),
    );
    browser.act(() => app.unmount());
    logged.mockRestore();

    expect(errors).toEqual([]);
  });
});
