// Compiled against `crosstive-routes.d.ts` here, as an app is. Every
// `@ts-expect-error` is a mistake the types must catch.

import {
  Link,
  Redirect,
  Stack,
  useLocalSearchParams,
  useRouter,
  type Href,
  type Route,
  type RouteParams,
} from "@crosstive/router";
import { Pressable, Text } from "react-native";

type Same<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;
const same = <A, B>(_: Same<A, B>) => {};

export function Paths({ id, any }: { id: string; any: string }) {
  const router = useRouter();

  router.push("/");
  router.push("/settings");
  router.push("/settings?tab=a#top");
  router.push("/items/42");
  router.push(`/items/${id}`);
  router.push(`/items/${id}?tab=${any}`);
  router.push(`/items/${id}/edit`);
  router.push("/docs/a/b/c");
  router.push(`/docs/${any}`);

  // @ts-expect-error no such file
  router.push("/setings");
  // @ts-expect-error a path starts with "/"
  router.push("settings");
  // @ts-expect-error a group is not part of a URL
  router.push("/(tabs)/settings");
  // @ts-expect-error the param is empty
  router.push("/items/");
  // @ts-expect-error no file takes two segments there
  router.push("/items/42/reviews");
  // @ts-expect-error the same, with a value
  router.push(`/items/${id}/reviews`);
  // @ts-expect-error a catch-all needs a segment
  router.push("/docs");
  // @ts-expect-error a plain string may be anything
  router.push(any);
  // @ts-expect-error the file's own spelling needs its params
  router.navigate("/nowhere/[id]");

  router.replace({ pathname: "/settings" });
  router.replace({ pathname: "/settings", params: { tab: "a", page: 2 } });
  router.replace({ pathname: "/items/[id]", params: { id: 42, tab: any } });
  router.replace({ pathname: "/docs/[...path]", params: { path: ["a", 1] } });
  // @ts-expect-error `params` is missing
  router.replace({ pathname: "/items/[id]" });
  // @ts-expect-error `id` is missing
  router.replace({ pathname: "/items/[id]", params: { tab: "a" } });
  // @ts-expect-error a catch-all param is a list
  router.replace({ pathname: "/docs/[...path]", params: { path: "a" } });
  // @ts-expect-error no such file
  router.replace({ pathname: "/item/[id]", params: { id } });

  const target: Href = id
    ? "/settings"
    : { pathname: "/items/[id]", params: { id } };
  router.push(target);
  const paths = ["/settings", "/about?x=1"] as const;
  paths.map((path) => router.push(path));
  router.setParams({ tab: "a", page: 2, gone: undefined, tags: ["x"] });

  return (
    <>
      <Link href="/about" style={{ fontSize: 12 }} replace>
        About
      </Link>
      <Link href={`/items/${id}`}>Item</Link>
      <Link href={target}>Either</Link>
      <Link href="/settings" asChild push>
        <Pressable>
          <Text>Settings</Text>
        </Pressable>
      </Link>
      {/* @ts-expect-error no such file */}
      <Link href="/abuot">About</Link>
      {/* @ts-expect-error a link that is its child has one element */}
      <Link href="/about" asChild>
        About
      </Link>
      <Redirect href="/" />
      {/* @ts-expect-error no such file */}
      <Redirect href="/sign-in" />
    </>
  );
}

export function Params() {
  const item = useLocalSearchParams<"/items/[id]">();
  same<(typeof item)["id"], string>(true);
  same<(typeof item)["tab"], string | string[] | undefined>(true);

  const doc = useLocalSearchParams<"/docs/[...path]", { tab?: string }>();
  same<(typeof doc)["path"], string[]>(true);
  same<(typeof doc)["tab"], string | undefined>(true);
  // @ts-expect-error not a param of this screen
  doc.id;

  const declared = useLocalSearchParams<{ id: string }>();
  same<typeof declared, { id: string }>(true);
  const open = useLocalSearchParams();
  same<(typeof open)["id"], string | string[] | undefined>(true);
  // @ts-expect-error no such file
  useLocalSearchParams<"/items/[slug]">();
}

export const Layout = () => (
  <Stack>
    <Stack.Screen name="items/[id]" options={{ title: "Item" }} />
    {/* @ts-expect-error no such screen */}
    <Stack.Screen name="item/[id]" />
  </Stack>
);

same<
  Route,
  | "/"
  | "/about"
  | "/docs/[...path]"
  | "/items/[id]"
  | "/items/[id]/edit"
  | "/settings"
>(true);
same<RouteParams<"/items/[id]">, { id: string }>(true);
same<RouteParams<"/about">, {}>(true);
