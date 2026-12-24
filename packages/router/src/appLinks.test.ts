import { expect, test } from "bun:test";

import { appLinks } from "./appLinks";

function start(initial: string | null) {
  let open: (event: { url: string }) => void = () => {};
  const links = appLinks({
    addEventListener: (_: string, handler: typeof open) => {
      open = handler;
      return { remove() {} };
    },
    getInitialURL: async () => initial,
  } as unknown as Parameters<typeof appLinks>[0]);
  return { links, open: (url: string) => open({ url }) };
}

test("a link that arrives before the first screen opens once it is there", async () => {
  const { links, open } = start(null);
  const opened: string[] = [];

  open("my-app://plants");
  expect(await links.getInitialURL()).toBeNull();
  const stop = links.subscribe((url) => opened.push(url));
  expect(opened).toEqual([]);
  links.ready();
  expect(opened).toHaveLength(1);
  expect(opened[0]).toEndWith("/plants");

  open("my-app://settings");
  expect(opened).toHaveLength(2);
  stop();
  open("my-app://later");
  expect(opened).toHaveLength(2);
});

test("the link that started the app is the initial one", async () => {
  const { links } = start("my-app://plants");
  expect(await links.getInitialURL()).toEndWith("/plants");
});

test("the answer of a sign-in app is no link", async () => {
  const answer = "kakao0123://oauth?code=secret";
  const { links, open } = start(answer);
  expect(await links.getInitialURL()).toBeNull();
  const opened: string[] = [];
  links.subscribe((url) => opened.push(url));
  links.ready();
  open(answer);
  open("nidlogin.com.example.app://thirdPartyLoginResult?code=0");
  expect(opened).toEqual([]);
  open("kakao0123://kakaolink?item=42");
  expect(opened).toHaveLength(1);
});
