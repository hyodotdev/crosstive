import React from "react";
import { Platform, StyleSheet, type TextStyle } from "react-native";
import { render, screen } from "@testing-library/react-native";

import {
  Typography,
  TypographyInverted,
  type TypographyProps,
} from "./Typography";
import type { FontFamilies } from "../../theme/types";
import { ThemeProvider } from "../../../test/ThemeProvider";

let font: { body: FontFamilies } | undefined;

const providerFont = {
  normal: "Brand",
  thin: "Brand-Thin",
  bold: "Brand-Bold",
};

function renderText(): { body: TextStyle; heading: TextStyle } {
  render(
    <ThemeProvider font={font}>
      <>
        <Typography.Body1 testID="body">Body</Typography.Body1>
        <Typography.Heading1 testID="heading">Heading</Typography.Heading1>
      </>
    </ThemeProvider>,
  );

  return {
    body: StyleSheet.flatten(screen.getByTestId("body").props.style),
    heading: StyleSheet.flatten(screen.getByTestId("heading").props.style),
  };
}

describe("text font families", () => {
  afterEach(() => {
    font = undefined;
    jest.restoreAllMocks();
  });

  it("uses the platform font when no font is configured", () => {
    const { body, heading } = renderText();

    expect(body.fontFamily).toBeUndefined();
    expect(heading.fontFamily).toBeUndefined();
    // The platform font still needs the weight to render headings bold.
    expect(heading.fontWeight).toBe("bold");
    expect(body.fontWeight).toBeUndefined();
  });

  it("keeps the weight on Android with the platform font", () => {
    jest.replaceProperty(Platform, "OS", "android");

    expect(renderText().heading.fontWeight).toBe("bold");
  });

  it("applies the provider font by weight", () => {
    font = { body: providerFont };

    const { body, heading } = renderText();

    expect(body.fontFamily).toBe("Brand");
    expect(heading.fontFamily).toBe("Brand-Bold");
    expect(body.fontWeight).toBeUndefined();
  });

  it("never adds a weight on top of a font file", () => {
    font = { body: providerFont };

    expect(renderText().heading.fontWeight).toBeUndefined();

    jest.replaceProperty(Platform, "OS", "android");

    expect(renderText().heading.fontWeight).toBeUndefined();
  });

  describe("$fontWeight", () => {
    /** The style of one text drawn with the given weight. */
    function styleOf(
      Component: typeof Typography.Body1,
      weight: TypographyProps["$fontWeight"],
    ): TextStyle {
      render(
        <ThemeProvider font={font}>
          <Component $fontWeight={weight} testID="text">
            Text
          </Component>
        </ThemeProvider>,
      );

      return StyleSheet.flatten(screen.getByTestId("text").props.style);
    }

    it("sets the weight of the platform font", () => {
      expect(styleOf(Typography.Body1, "bold").fontWeight).toBe("bold");
      expect(styleOf(Typography.Body1, "thin").fontWeight).toBe("100");
      // Over the bold a heading has by itself.
      expect(styleOf(Typography.Heading1, "normal").fontWeight).toBe("normal");
      expect(styleOf(TypographyInverted.Body2, "bold").fontWeight).toBe("bold");
      expect(styleOf(Typography.Body1, "bold").fontFamily).toBeUndefined();
    });

    it("picks the file of that weight from a configured font", () => {
      font = { body: providerFont };

      expect(styleOf(Typography.Body1, "bold")).toMatchObject({
        fontFamily: "Brand-Bold",
      });
      expect(styleOf(Typography.Body1, "thin").fontFamily).toBe("Brand-Thin");
      expect(styleOf(Typography.Heading1, "normal").fontFamily).toBe("Brand");
      // The file is the weight. A `fontWeight` on top would thicken it.
      expect(styleOf(Typography.Body1, "bold").fontWeight).toBeUndefined();
    });

    it("picks the file on Android too, for any font", () => {
      jest.replaceProperty(Platform, "OS", "android");
      font = { body: providerFont };

      expect(styleOf(Typography.Body1, "bold").fontFamily).toBe("Brand-Bold");
      // A heading is bold by itself. It used to stay on the regular file of
      // another font there.
      expect(renderText().heading.fontFamily).toBe("Brand-Bold");
    });

    it("falls back to the regular file for a weight the font has no file for", () => {
      font = { body: { normal: "Brand" } };

      expect(styleOf(Typography.Body1, "bold").fontFamily).toBe("Brand");
    });

    it("is not passed on to the text view", () => {
      styleOf(Typography.Body1, "bold");

      expect(screen.getByTestId("text").props).not.toHaveProperty(
        "$fontWeight",
      );
    });
  });

  it("draws headings in their own family when there is one", () => {
    render(
      <ThemeProvider
        font={{ body: { normal: "Brand" }, heading: { normal: "Title" } }}
      >
        <Typography.Heading1 testID="heading">Heading</Typography.Heading1>
        <Typography.Body1 testID="body">Body</Typography.Body1>
      </ThemeProvider>,
    );
    const familyOf = (testID: string) =>
      StyleSheet.flatten(screen.getByTestId(testID).props.style).fontFamily;

    expect(familyOf("heading")).toBe("Title");
    expect(familyOf("body")).toBe("Brand");
  });
});
