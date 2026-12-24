# @crosstive/router

File-based routing for React Native apps: each file under `app/` is a screen
at the URL of its path. It is [React Navigation](https://reactnavigation.org)
with the navigators and the linking table built from your files.

```tsx
// App.tsx
import { Router } from "@crosstive/router";

export default function App() {
  return <Router routes={require.context("./app")} />;
}
```

```tsx
// app/items/[id].tsx is /items/42
import { useLocalSearchParams } from "@crosstive/router";
import { Text } from "react-native";

export default function Item() {
  const { id } = useLocalSearchParams<"/items/[id]">();
  return <Text>Item {id}</Text>;
}
```

```tsx
<Link href="/items/42">Open</Link>
<Link href="/itms/42">Open</Link> // does not compile: no file answers it
```

It has stacks, tabs, the system's own tab bar, and a drawer, checks every path against your files, opens
links from outside the app, and renders pages to HTML on the web. The file rules
and the names of its components and hooks follow
[Expo Router](https://docs.expo.dev/router/introduction/); the code is its own,
and it needs no Expo package.

An app from `npx crosstive create` has it set up. To add it to another app,
and for stacks, tabs, a drawer, params, and links, read
[Add screens and navigation](https://crosstive.hyo.dev/guides/navigation).

**Owner:** `packages/router`. **Status:** built
([ADR 0020](https://github.com/hyodotdev/crosstive/blob/main/knowledge/decisions/0020-file-based-router.md),
[ADR 0024](https://github.com/hyodotdev/crosstive/blob/main/knowledge/decisions/0024-typed-routes-and-rendered-pages.md)).
It has no native code and no module spec, and it is released at the one
Crosstive version.

## What the package holds

| File                                   | Holds                                                                                 |
| -------------------------------------- | ------------------------------------------------------------------------------------- |
| `src/tree.js`                          | The route tree from the file names. Plain JavaScript, because Metro's config loads it |
| `src/metro.js`                         | `withRouter`, which writes the app's `crosstive-routes.d.ts`                          |
| `src/routes.ts`                        | The linking config, and URL and href paths                                            |
| `src/href.ts`                          | The types that check a path                                                           |
| `src/actions.ts`                       | The navigation action that takes the app to the state a URL describes                 |
| `src/Router.tsx`                       | `Router`: the navigation container and the links the system opens                     |
| `src/navigators.tsx`, `src/drawer.tsx` | `Stack`, `Tabs`, and `Drawer`, which draw the screens next to the layout file         |
| `src/native-tabs.tsx`                  | `NativeTabs`, the system's tab bar; `NativeTabsBase.web.tsx` draws it in a browser    |
| `src/hooks.ts`                         | `useRouter`, `useLocalSearchParams`, `usePathname`, `useSegments`                     |
| `src/Link.tsx`, `src/Head.tsx`         | `Link`, `Redirect`, and `Head`                                                        |
| `src/server.tsx`, `bin/render-web.mjs` | Pages as HTML, for `web.output` `static` and `server`                                 |
| `type-tests/`                          | Right and wrong paths, compiled by `src/types.test.ts`; not published                 |

`tree.js`, `routes.ts`, and `actions.ts` import nothing from React Native, so `bun test`
checks them against React Navigation's own URL matching. The components are
checked in an app created from packed tarballs, on a simulator, a phone, and
in a browser.

## Changing it

1. A name an app imports, a file naming rule, or an error an app can see is a
   public contract: follow the
   [Public Contract Design Gate](https://github.com/hyodotdev/crosstive/blob/main/knowledge/internal/02-architecture.md#public-contract-design-gate).
2. Add the case to `src/routes.test.ts`, or to `type-tests/` for a type, first, then run `bun test` and
   `bun run typecheck` here.
3. Update [the guide](https://github.com/hyodotdev/crosstive/blob/main/packages/docs/content/guides/navigation.md) in the same
   change.
