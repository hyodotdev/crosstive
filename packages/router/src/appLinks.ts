import type { Linking as LinkingModule } from "react-native";

import { routeUrl } from "./routes";

type Listener = (url: string) => void;

/** What KakaoTalk and the Naver app answer a sign-in with on iOS. It is for their modules. */
const SIGN_IN_ANSWER = /^(kakao[^:]*:\/\/oauth|nidlogin\.)/i;

/**
 * The links that open the app. React Navigation drops one that arrives before
 * its first screen is there, as when a tapped notification that started the app
 * opens a link, so it waits here.
 */
export function appLinks(
  Linking: Pick<typeof LinkingModule, "addEventListener" | "getInitialURL">,
) {
  let waiting: string | null = null;
  let listener: Listener | null = null;
  let isReady = false;

  const deliver = () => {
    if (!isReady || !listener || waiting === null) return;
    const url = waiting;
    waiting = null;
    listener(url);
  };
  Linking.addEventListener("url", ({ url }) => {
    if (SIGN_IN_ANSWER.test(url)) return;
    waiting = routeUrl(url);
    deliver();
  });

  return {
    async getInitialURL(): Promise<string | null> {
      const url = await Linking.getInitialURL();
      return url && !SIGN_IN_ANSWER.test(url) ? routeUrl(url) : null;
    },
    subscribe(next: Listener) {
      listener = next;
      deliver();
      return () => {
        listener = null;
      };
    },
    /** Call when the first screen is there. */
    ready() {
      isReady = true;
      deliver();
    },
  };
}
