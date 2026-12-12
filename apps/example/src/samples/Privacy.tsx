import { useState } from "react";

import {
  AppleAuthentication,
  AppleAuthenticationError,
} from "@crosstive/apple-authentication";
import { TrackingTransparency } from "@crosstive/tracking-transparency";

import { Button, Card, Label, Row, Screen } from "../ui";

function SignIn() {
  const [message, setMessage] = useState("Signed out");
  const signIn = async () => {
    try {
      const credential = await AppleAuthentication.signIn();
      setMessage(
        credential === null
          ? "You closed the sheet"
          : // Apple sends the name only the first time.
            `Signed in${credential.givenName ? ` as ${credential.givenName}` : ""}`,
      );
    } catch (error) {
      if (!(error instanceof AppleAuthenticationError)) {
        throw error;
      }
      setMessage(`Not signed in: ${error.code}`);
    }
  };
  return (
    <Card>
      <Label kind="title">Sign in with Apple</Label>
      <Label>{message}</Label>
      <Button icon="person" title="Sign in" onPress={signIn} />
    </Card>
  );
}

function Tracking() {
  const [status, setStatus] = useState(() => TrackingTransparency.status());
  const ask = async () => setStatus(await TrackingTransparency.request());
  return (
    <Card>
      <Label kind="title">Tracking</Label>
      <Row label="Permission" value={status ?? "Not on this platform"} />
      <Button
        icon="shield"
        title="Ask for permission"
        onPress={ask}
        // iOS shows the question once.
        disabled={status !== "undetermined"}
      />
      <Label kind="muted">This app tracks nothing, whatever you answer.</Label>
    </Card>
  );
}

/** The two questions Apple's own sheets ask. */
export function Privacy() {
  return (
    <Screen>
      <SignIn />
      <Tracking />
    </Screen>
  );
}
