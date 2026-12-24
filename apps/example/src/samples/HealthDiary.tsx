import { useCallback, useEffect, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";

import {
  Health,
  HealthError,
  type HealthState,
  type HealthTotal,
} from "@crosstive/health";

import { Button, Card, Empty, Label, Row, Screen, useColors } from "../ui";

const HOUR = 3_600_000;
const midnight = (daysAgo = 0) => {
  const day = new Date();
  return new Date(
    day.getFullYear(),
    day.getMonth(),
    day.getDate() - daysAgo,
  ).getTime();
};

/** Everything the diary shows. */
async function readDiary() {
  const today = { start: midnight() };
  const [days, water, heart, night] = await Promise.all([
    Health.totals("steps", { start: midnight(6) }, "day"),
    Health.total("water", today),
    Health.total("heart-rate", today),
    Health.sleep({ start: Date.now() - 24 * HOUR }),
  ]);
  const asleep = night
    .filter(({ kind }) => kind !== "awake" && kind !== "in-bed")
    .reduce((sum, { start, end }) => sum + end - start, 0);
  return { days, water, heart, asleep };
}

/** The week's steps, and today's water, heart rate, and sleep. */
export function HealthDiary() {
  const colors = useColors();
  const [state, setState] = useState<HealthState>();
  const [diary, setDiary] = useState<Awaited<ReturnType<typeof readDiary>>>();
  const [message, setMessage] = useState<string>();

  useEffect(() => {
    Health.state().then(setState);
  }, []);

  const attempt = useCallback(async (step: () => Promise<unknown>) => {
    setMessage(undefined);
    try {
      await step();
      setDiary(await readDiary());
    } catch (error) {
      if (!(error instanceof HealthError)) throw error;
      setMessage(error.message);
    }
  }, []);

  const connect = () =>
    attempt(() =>
      Health.requestPermission({
        read: ["steps", "water", "heart-rate", "sleep"],
        write: ["water"],
      }),
    );
  const drink = () =>
    attempt(() => {
      const now = Date.now();
      return Health.add("water", [
        { value: 0.25, start: now - 1000, end: now },
      ]);
    });

  if (state === "unavailable")
    return (
      <Empty icon="person" color={colors.red} title="No health data here">
        This device keeps none.
      </Empty>
    );
  if (state === "needs-install")
    return (
      <Screen>
        <Empty
          icon="person"
          color={colors.red}
          title="Health Connect is missing"
        >
          Install it from Google Play, then come back.
        </Empty>
        {Platform.OS === "android" && (
          <Button
            title="Open Google Play"
            onPress={Health.openSettingsAndroid}
          />
        )}
      </Screen>
    );
  return (
    <Screen>
      {diary ? (
        <>
          <Card>
            <Label kind="title">Steps this week</Label>
            <Week days={diary.days} color={colors.green} />
          </Card>
          <Card>
            <Row label="Water today" value={`${diary.water ?? 0} l`} />
            <Row
              label="Heart rate today"
              value={
                diary.heart === null
                  ? "No data"
                  : `${Math.round(diary.heart)} bpm`
              }
            />
            <Row
              label="Sleep last night"
              value={
                diary.asleep === 0
                  ? "No data"
                  : `${(diary.asleep / HOUR).toFixed(1)} hours`
              }
            />
          </Card>
          <Button icon="plus" title="Drink a glass of water" onPress={drink} />
        </>
      ) : (
        <>
          <Empty icon="person" color={colors.red} title="Your day in numbers">
            Steps, water, heart rate, and sleep from this phone. Nothing leaves
            it.
          </Empty>
          <Button title="Connect to your health data" onPress={connect} />
        </>
      )}
      {message && <Label kind="muted">{message}</Label>}
    </Screen>
  );
}

function Week({ days, color }: { days: HealthTotal[]; color: string }) {
  const most = Math.max(...days.map(({ value }) => value ?? 0), 1);
  return (
    <View style={styles.week}>
      {days.map(({ start, value }) => (
        <View key={start} style={styles.day}>
          <Label kind="muted">{value ? Math.round(value) : ""}</Label>
          <View
            style={[
              styles.bar,
              {
                backgroundColor: color,
                height: 4 + (96 * (value ?? 0)) / most,
              },
            ]}
          />
          <Label kind="muted">
            {new Date(start).toLocaleDateString("en", { weekday: "narrow" })}
          </Label>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  week: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  day: { flex: 1, alignItems: "center", gap: 6 },
  bar: { width: "100%", borderRadius: 6 },
});
