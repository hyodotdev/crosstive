import React, { type ReactElement } from "react";
import { render, screen } from "@testing-library/react-native";

import { createComponent } from "../../test/testUtils";
import { Button } from "../components/Button/Button";
import { Card } from "../components/Card/Card";
import { CustomPressable } from "../components/CustomPressable/CustomPressable";
import { IconButton } from "../components/IconButton/IconButton";

const press = (): void => undefined;

it.each([
  ["Button", <Button key="b" onPress={press} role="link" text="Open" />],
  [
    "IconButton",
    <IconButton icon="Plus" key="i" onPress={press} role="link" />,
  ],
  ["Card", <Card key="c" onPress={press} role="link" />],
  ["CustomPressable", <CustomPressable key="p" onPress={press} role="link" />],
])("%s in a link is announced as one", (_name, element: ReactElement) => {
  render(createComponent(element));

  expect(screen.getByRole("link")).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});
