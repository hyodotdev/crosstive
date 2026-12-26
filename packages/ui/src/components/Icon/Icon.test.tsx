import React, { type ReactElement } from "react";
import type { RenderAPI } from "@testing-library/react-native";
import { render } from "@testing-library/react-native";
import { createComponent, renderedContent } from "../../../test/testUtils";
import { Icon, iconList } from "./Icon";

let testingLib: RenderAPI;

const Component = (): ReactElement => createComponent(<Icon name="Person" />);

describe("[Icon]", () => {
  it("should render without crashing", () => {
    testingLib = render(Component());

    const json = testingLib.toJSON();

    expect(renderedContent(json)).toBeTruthy();
  });

  describe("accessibility", () => {
    it("is an image with the given name", () => {
      testingLib = render(
        createComponent(
          <Icon accessibilityLabel="Verified" name="SealCheck" />,
        ),
      );

      const icon = testingLib.getByRole("image", { name: "Verified" });

      expect(icon.props.accessible).toBe(true);
    });

    it("is hidden from assistive technology without a label", () => {
      testingLib = render(
        createComponent(<Icon name="SealCheck" testID="seal" />),
      );

      const icon = testingLib.getByTestId("seal", {
        includeHiddenElements: true,
      });

      expect(icon.props["aria-hidden"]).toBe(true);
      expect(testingLib.queryByRole("image")).toBeNull();
    });
  });

  it("passes testID and a text style to the glyph", () => {
    testingLib = render(
      createComponent(
        <Icon
          name="Person"
          style={{ marginRight: 4, textAlign: "center" }}
          testID="person-icon"
        />,
      ),
    );

    expect(
      testingLib.getByTestId("person-icon", { includeHiddenElements: true }),
    ).toHaveStyle({
      marginRight: 4,
      textAlign: "center",
    });
  });

  it.each([
    ["small", 18],
    ["medium", 24],
    ["large", 32],
    [40, 40],
  ] as const)("draws size %s with %i points", (size, fontSize) => {
    testingLib = render(
      createComponent(<Icon name="Person" size={size} testID="icon" />),
    );
    const icon = testingLib.getByTestId("icon", {
      includeHiddenElements: true,
    });

    expect(icon).toHaveStyle({ fontFamily: "CrosstiveIcons", fontSize });
    expect(icon.props.allowFontScaling).toBe(false);
  });

  it("draws the glyph at the place of the name in the list", () => {
    testingLib = render(
      createComponent(<Icon name={iconList[5]} testID="icon" />),
    );

    expect(
      testingLib.getByTestId("icon", { includeHiddenElements: true }),
    ).toHaveTextContent(String.fromCodePoint(0xe900 + 5));
  });
});
