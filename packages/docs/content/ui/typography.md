---
title: Typography
description: Titles, headings, and body text in the sizes, the colors, and the font of your theme.
generated: ui Typography, props Typography
---

## Choose a size

| For      | Components                                                                                                        |
| -------- | ----------------------------------------------------------------------------------------------------------------- |
| Titles   | `Typography.Title`                                                                                                |
| Headings | `Typography.Heading1`, `Typography.Heading2`, `Typography.Heading3`, `Typography.Heading4`, `Typography.Heading5` |
| Body     | `Typography.Body1`, `Typography.Body2`, `Typography.Body3`, `Typography.Body4`                                    |

The number only sets the size. For a heading that a screen reader can jump to,
add `accessibilityRole="header"`.

`TypographyInverted` has the same variants in the contrast color, for text on a
filled surface:

```tsx
import { TypographyInverted } from "@crosstive/ui";
import { styled } from "@crosstive/ui/styled";
import { View } from "react-native";

const Banner = styled(View)`
  background-color: ${({ theme }) => theme.role.primary};
  padding: 16px;
`;

function OfflineBanner() {
  return (
    <Banner>
      <TypographyInverted.Body2>You are offline.</TypographyInverted.Body2>
    </Banner>
  );
}
```

## Use your font

Give the font to [`UIProvider`](/ui/theming#use-your-own-font). `$fontWeight`
then picks the file of that weight. React Native's own `Text` does not know the
theme and keeps the font of the system.
