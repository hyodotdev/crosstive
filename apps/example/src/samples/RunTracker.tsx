import { useCallback, useEffect, useState } from "react";

import {
  BackgroundLocation,
  type BackgroundLocationAccess,
  BackgroundLocationError,
} from "@crosstive/background-location";

import { clearRun, meters, onRun, run } from "../run";
import { Button, Card, clock, Label, Row, Screen } from "../ui";

const answers: Record<BackgroundLocationAccess, string> = {
  always: "Always",
  "while-in-use": "While in use",
  denied: "Not allowed",
  "not-asked": "Not asked",
};

/** Records a run, also while the phone is locked, and watches where it began. */
export function RunTracker() {
  const [access, setAccess] = useState<BackgroundLocationAccess>("not-asked");
  const [tracking, setTracking] = useState(false);
  const [watched, setWatched] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [{ positions, crossings }, setRun] = useState(run);

  const refresh = useCallback(async () => {
    setAccess(await BackgroundLocation.permission());
    setTracking(await BackgroundLocation.tracking());
    setWatched((await BackgroundLocation.areas()).length > 0);
  }, []);
  useEffect(() => {
    refresh();
    return onRun(() => setRun(run()));
  }, [refresh]);

  const act = (action: () => Promise<void>) => async () => {
    setMessage(null);
    try {
      await BackgroundLocation.requestPermission();
      await action();
    } catch (error) {
      if (!(error instanceof BackgroundLocationError)) throw error;
      setMessage(error.message);
    }
    await refresh();
  };

  const start = act(async () => {
    clearRun();
    await BackgroundLocation.start({
      notificationTitle: "Your run is being recorded",
      accuracy: "high",
    });
  });

  const first = positions[0];
  const last = positions.at(-1);

  const watch = act(async () => {
    if (last === undefined) return;
    const { latitude, longitude } = last;
    await BackgroundLocation.setAreas(
      watched ? [] : [{ id: "Here", latitude, longitude, radius: 150 }],
    );
  });

  return (
    <Screen>
      <Card>
        <Label kind="title">{`${Math.round(meters(positions))} m`}</Label>
        <Row
          label="Time"
          value={first && last ? clock((last.time - first.time) / 1000) : "–"}
        />
        <Row label="Positions" value={String(positions.length)} />
        <Row label="Location" value={answers[access]} />
        <Button
          icon="pin"
          title={tracking ? "End the run" : "Start a run"}
          onPress={
            tracking ? () => BackgroundLocation.stop().then(refresh) : start
          }
        />
      </Card>
      <Card>
        <Label kind="heading">This place</Label>
        <Label kind="muted">
          Leave the app after this. It lists when you come and go.
        </Label>
        <Button
          quiet
          disabled={last === undefined}
          title={watched ? "Stop watching it" : "Watch where I am"}
          onPress={watch}
        />
        {crossings.map(({ time, entered }) => (
          <Row
            key={time}
            label={new Date(time).toLocaleString()}
            value={entered ? "Came" : "Left"}
          />
        ))}
      </Card>
      {message !== null && <Label kind="muted">{message}</Label>}
    </Screen>
  );
}
