import { useState } from "react";

import { Application } from "@crosstive/application";
import { InAppUpdates, InAppUpdatesError } from "@crosstive/in-app-updates";

import { Button, Card, Label, Row, Screen } from "../ui";

/** The installed version, and whether Google Play has a newer one. */
export function AppUpdate() {
  const [message, setMessage] = useState("Not checked yet");
  const check = async () => {
    try {
      const update = await InAppUpdates.check();
      if (update?.immediateAllowed) {
        // Google Play takes over the screen and restarts the app.
        await InAppUpdates.start("immediate");
      }
      setMessage(update === null ? "Up to date" : `Update ${update.state}`);
    } catch (error) {
      if (!(error instanceof InAppUpdatesError)) {
        throw error;
      }
      setMessage(
        `Google Play did not answer (${error.code}). It answers only an app it installed.`,
      );
    }
  };
  return (
    <Screen>
      <Card>
        <Label kind="title">Google Play</Label>
        <Row label="Installed version" value={Application.version()} />
        <Label>{message}</Label>
        <Button icon="download" title="Look for an update" onPress={check} />
      </Card>
    </Screen>
  );
}
