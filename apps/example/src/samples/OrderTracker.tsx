import { useEffect, useState } from "react";

import {
  LiveActivities,
  LiveActivitiesError,
  type LiveActivityContent,
} from "@crosstive/live-activities";

import { Button, Card, Label, Progress, Row, Screen, useColors } from "../ui";

const ID = "order";
const STOPS = [
  { title: "In the kitchen", text: "Two pizzas are in the oven", minutes: 24 },
  { title: "On the way", text: "Mina picked up your order", minutes: 12 },
  { title: "Almost there", text: "Mina is around the corner", minutes: 2 },
];

const content = (stop: number): LiveActivityContent => ({
  title: STOPS[stop].title,
  text: STOPS[stop].text,
  shortText: `${STOPS[stop].minutes} min`,
  symbolIOS: stop === 0 ? "frying.pan.fill" : "bicycle",
  progress: (stop + 1) / STOPS.length,
  steps: STOPS.length,
  color: "#E8590C",
});

/** An order that stays in view on the Lock Screen, and a timer that runs by itself. */
export function OrderTracker() {
  const colors = useColors();
  const [stop, setStop] = useState<number>();
  const [message, setMessage] = useState<string>();

  useEffect(() => {
    const subscription = LiveActivities.onRemoved(({ id }) => {
      if (id === ID) setStop(undefined);
    });
    return () => subscription.remove();
  }, []);

  const attempt = async (step: () => Promise<unknown>) => {
    setMessage(undefined);
    try {
      await step();
    } catch (error) {
      if (!(error instanceof LiveActivitiesError)) throw error;
      setMessage(error.message);
    }
  };

  const order = () =>
    attempt(async () => {
      await LiveActivities.requestPermission();
      await LiveActivities.start(content(0), { id: ID });
      setStop(0);
    });

  const move = (next: number) =>
    attempt(async () => {
      if (next < STOPS.length) {
        await LiveActivities.update(ID, content(next), {
          alert: next === STOPS.length - 1,
        });
        setStop(next);
      } else {
        await LiveActivities.end(ID, {
          content: {
            title: "Delivered",
            text: "Enjoy your meal",
            symbolIOS: "checkmark.circle.fill",
            color: "#2B8A3E",
          },
          keepMs: 60_000,
        });
        setStop(undefined);
      }
    });

  const steep = () =>
    attempt(async () => {
      await LiveActivities.requestPermission();
      const now = Date.now();
      await LiveActivities.start(
        {
          title: "Green tea",
          text: "Take the leaves out in time",
          symbolIOS: "cup.and.saucer.fill",
          color: "#2B8A3E",
          startedAt: now,
          endsAt: now + 3 * 60_000,
        },
        { id: "tea" },
      );
    });

  return (
    <Screen>
      <Card>
        <Label kind="title">Pizza order</Label>
        {stop === undefined ? (
          <>
            <Label kind="muted">
              Order, then lock the phone or go to another app to follow it.
            </Label>
            <Button title="Order two pizzas" onPress={order} />
          </>
        ) : (
          <>
            <Row
              label={STOPS[stop].title}
              value={`${STOPS[stop].minutes} min`}
            />
            <Progress value={(stop + 1) / STOPS.length} color={colors.amber} />
            <Button
              title={stop < STOPS.length - 1 ? "Next stop" : "Delivered"}
              onPress={() => move(stop + 1)}
            />
          </>
        )}
      </Card>
      <Card>
        <Label kind="title">Tea timer</Label>
        <Label kind="muted">The system counts, even with the app closed.</Label>
        <Button
          quiet
          icon="clock"
          title="Steep for 3 minutes"
          onPress={steep}
        />
        <Button
          quiet
          title="Throw it away"
          onPress={() => attempt(() => LiveActivities.end("tea"))}
        />
      </Card>
      {message && <Label kind="muted">{message}</Label>}
    </Screen>
  );
}
