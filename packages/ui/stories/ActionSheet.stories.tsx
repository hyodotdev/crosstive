import type { Meta, StoryObj } from "@storybook/react";

import { Button, useUI } from "@crosstive/ui";

import { withThemeProvider } from "../.storybook/decorators";
import {
  StoryCanvas,
  StoryHeader,
  StoryRow,
  StorySection,
} from "../.storybook/story-ui";
import PhotoActions from "../examples/ActionSheet";

const ALBUMS = Array.from({ length: 24 }, (_, index) => ({
  text: `Album ${index + 1}`,
}));

function Sheet({
  description,
  open,
  title,
}: {
  description: string;
  open: (sheet: ReturnType<typeof useUI>["actionSheet"]) => void;
  title: string;
}) {
  const { actionSheet } = useUI();

  return (
    <StoryCanvas>
      <StoryHeader description={description} title={title} />
      <StorySection label="Scenario">
        <StoryRow>
          <Button onPress={() => open(actionSheet)} text="Open the sheet" />
        </StoryRow>
      </StorySection>
    </StoryCanvas>
  );
}

const meta = {
  title: "Feedback/ActionSheet",
  decorators: [withThemeProvider],
  parameters: {
    docs: {
      description: {
        component:
          "Actions for one thing, from the bottom of the screen: the system's own sheet on iOS, and one in the colors of the theme on Android and the web. Open it with `actionSheet` of `useUI`. For actions beside the element that opens them, use Menu; when the choices need fields or descriptions, use BottomSheet.",
      },
      accessibility: [
        "- Each action is a button named by its `text`. A disabled one stays in the sheet and is reported as disabled.",
        "- The screen behind is not reachable while the sheet is open.",
        "- The cancel row, a press outside, the Android back button, and Escape on the web all close it and call `onCancel`.",
      ].join("\n"),
    },
  },
} satisfies Meta;

export default meta;

type Story = StoryObj<typeof meta>;

/** Three actions on a photo: one ordinary, one disabled, one destructive. */
export const Usage: Story = { render: () => <PhotoActions /> };

/** Without a title the sheet holds the actions alone. */
export const Playground: Story = {
  render: () => (
    <Sheet
      description="Two actions, and a cancel row with a text of its own."
      open={(sheet) =>
        sheet.open({
          cancelText: "Not now",
          items: [{ text: "Take a photo" }, { text: "Choose a photo" }],
        })
      }
      title="Actions alone"
    />
  ),
};

/** More actions than fit scroll, and the cancel row stays in reach. */
export const LongList: Story = {
  render: () => (
    <Sheet
      description="Twenty-four albums. The list scrolls inside the sheet."
      open={(sheet) => sheet.open({ items: ALBUMS, title: "Move to an album" })}
      title="A long list"
    />
  ),
};
