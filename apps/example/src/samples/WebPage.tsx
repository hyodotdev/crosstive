import { useState } from "react";

import {
  WebBrowser,
  WebBrowserError,
  type WebBrowserErrorCode,
} from "@crosstive/web-browser";

import { platform } from "../platform";
import { redirectUrl, signInPage } from "../signInPage";
import { Button, Card, Field, Label, Row, Screen, useColors } from "../ui";

const REASONS: Record<WebBrowserErrorCode, string> = {
  busy: "A page is already open.",
  "invalid-url": "That is not the address of a web page.",
  "invalid-option": "The browser does not take these colors.",
  unavailable: "No browser here can show the page, or it blocked the window.",
  failed: "The browser did not open the page.",
};

/** Runs `action` and returns why it failed, or `null`. */
async function reasonOf(action: () => Promise<void>): Promise<string | null> {
  try {
    await action();
    return null;
  } catch (error) {
    if (!(error instanceof WebBrowserError)) {
      throw error;
    }
    return REASONS[error.code];
  }
}

/** Shows a page over the app. */
function Reader() {
  const colors = useColors();
  const [address, setAddress] = useState("https://crosstive.hyo.dev");
  const [message, setMessage] = useState<string | null>(null);

  const open = async () => {
    setMessage(null);
    const reason = await reasonOf(() =>
      WebBrowser.open(address, { toolbarColor: colors.accent }),
    );
    setMessage(
      reason ??
        (platform === "web" ? "Opened in a new tab" : "You closed the page"),
    );
  };

  return (
    <Card>
      <Label kind="title">Read a page</Label>
      <Field
        value={address}
        onChangeText={setAddress}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
      />
      <Button icon="browser" title="Open" onPress={open} />
      {message !== null && <Label kind="muted">{message}</Label>}
    </Card>
  );
}

/** Opens a sign-in page and shows what it brings back to the app. */
function SignInRoundTrip() {
  const [answer, setAnswer] = useState<[string, string][]>([]);
  const [message, setMessage] = useState<string | null>(null);

  const signIn = async () => {
    setAnswer([]);
    setMessage(null);
    const query = new URLSearchParams({
      redirect_uri: redirectUrl,
      state: Date.now().toString(36),
    });
    const reason = await reasonOf(async () => {
      const returned = await WebBrowser.authenticate(
        `${signInPage}?${query}`,
        redirectUrl,
      );
      if (returned === null) {
        setMessage("You closed the page before it was done");
      } else {
        setAnswer([
          ...new URLSearchParams(returned.slice(returned.indexOf("?") + 1)),
        ]);
      }
    });
    if (reason !== null) {
      setMessage(reason);
    }
  };

  return (
    <Card>
      <Label kind="title">Sign in on a page</Label>
      <Label kind="muted">
        The page stands in for a provider: it asks for nothing, and returns to
        the app with a made-up code.
      </Label>
      {answer.map(([name, value]) => (
        <Row key={name} label={name} value={value} />
      ))}
      {message !== null && <Label>{message}</Label>}
      <Button quiet icon="key" title="Sign in" onPress={signIn} />
    </Card>
  );
}

/** A page in the system's browser, and a sign-in that comes back. */
export function WebPage() {
  return (
    <Screen>
      <Reader />
      <SignInRoundTrip />
    </Screen>
  );
}
