import type { Preview } from "@storybook/react";

const preview: Preview = {
  parameters: {
    controls: {
      matchers: { color: /(background|color)$/i, date: /Date$/ },
    },
  },
  initialGlobals: { theme: "light" },
  globalTypes: {
    theme: {
      name: "Theme",
      toolbar: {
        items: [
          { value: "light", title: "Light" },
          { value: "dark", title: "Dark" },
        ],
        title: "Theme",
        dynamicTitle: true,
      },
    },
  },
};

export default preview;
