# @crosstive/ui

Components, themes, and compile-time styles for React Native, on iOS, Android,
and the web.

```tsx
import { Button, Typography, UIProvider, useUI } from "@crosstive/ui";

function Save() {
  const { snackbar } = useUI();
  return (
    <>
      <Typography.Heading3>Hello</Typography.Heading3>
      <Button text="Save" onPress={() => snackbar.open({ text: "Saved" })} />
    </>
  );
}

export default function App() {
  return (
    <UIProvider>
      <Save />
    </UIProvider>
  );
}
```

```tsx
import { styled } from "@crosstive/ui/styled";

const Panel = styled.View`
  padding: 16px;
  border-radius: 12px;
  background-color: ${({ theme }) => theme.bg.paper};
`;
```

It has buttons, fields, sheets, dialogs, menus, a calendar, and charts, follows
the system's dark mode, and takes your colors and your font. It needs no Expo
package.

[Crosstive UI](https://crosstive.hyo.dev/ui) sets it up in three steps and shows
every component running. An app on CPK UI or kstyled moves with
[this guide](https://crosstive.hyo.dev/ui/from-cpk-ui).

**Owner:** `packages/ui`. **Status:** built
([ADR 0034](https://github.com/hyodotdev/crosstive/blob/main/knowledge/decisions/0034-a-ui-package.md)).
It has no native code of its own and no module spec, and it is released at the
one Crosstive version.

## What the package holds

| Path                           | Holds                                                                                    |
| ------------------------------ | ---------------------------------------------------------------------------------------- |
| `src/index.ts`                 | Everything `@crosstive/ui` exports; the other entries are in `exports` of `package.json` |
| `src/components/<Name>/`       | One component and its tests                                                              |
| `src/providers/UIProvider.tsx` | `UIProvider`, `useUI`, and the messages and sheets that `useUI` opens                    |
| `src/theme/`                   | The colors, their contrast, and the light and the dark side                              |
| `src/styled/`                  | `styled` and `css`, which read a template while the app runs                             |
| `src/babel.js`                 | The Babel plugin, which reads the same templates while the app is bundled                |
| `fonts/CrosstiveIcons.ttf`     | The icons. A build puts them into the app because `crosstive.fonts` lists the file       |
| `examples/`                    | One example per component. The docs show its code and, through `apps/ui`, run it         |
| `stories/`                     | The states of each component, for Storybook                                              |
| `type-tests/`                  | An app that adds its own color to the theme, compiled by `bun run typecheck`             |

`styled/css-core.js` reads CSS for both the plugin and the runtime, so a style
means the same with and without the plugin.

## Changing it

1. Keep the look: sizes, spaces, and colors are those of CPK UI until the owner
   decides otherwise. A name an app imports, a prop, or a color is a public contract: follow the
   [Public Contract Design Gate](https://github.com/hyodotdev/crosstive/blob/main/knowledge/internal/02-architecture.md#public-contract-design-gate).
2. Document each prop above its type. The tables of the docs come from there.
3. Add the case to the component's tests, then run `bun run test`,
   `bun run test:runtime`, which repeats the tests without the plugin, and
   `bun run typecheck` here.
4. Add the state to the component's story and look at it in light and dark: in a
   browser with `bun run storybook` here, and on iOS and Android with
   [`apps/ui`](https://github.com/hyodotdev/crosstive/tree/main/apps/ui).
   `bun run docs:example ui` at the root rebuilds the examples that the docs run.
5. Update [the component's page](https://github.com/hyodotdev/crosstive/tree/main/packages/docs/content/ui)
   in the same change.
