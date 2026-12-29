import { useState } from "react";

import { TrackingTransparency } from "@crosstive/tracking-transparency";

import { Button, Card, Label, Row, Screen } from "../ui";

/** Asks for the tracking permission and shows the answer. */
export function Privacy() {
  const [status, setStatus] = useState(() => TrackingTransparency.permission());
  const ask = async () =>
    setStatus(await TrackingTransparency.requestPermission());
  return (
    <Screen>
      <Card>
        <Label kind="title">Tracking</Label>
        <Row label="Permission" value={status ?? "Not on this platform"} />
        <Button
          icon="shield"
          title="Ask for permission"
          onPress={ask}
          // iOS shows the question once.
          disabled={status !== "not-asked"}
        />
        <Label kind="muted">
          Only the test ads in Ads look at your answer.
        </Label>
      </Card>
    </Screen>
  );
}
