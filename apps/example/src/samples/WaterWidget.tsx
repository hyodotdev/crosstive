import { useCallback, useEffect, useState } from "react";
import { Platform } from "react-native";

import { Widgets, WidgetsError, type WidgetFace } from "@crosstive/widgets";

import { Button, Card, Label, Progress, Row, Screen, useColors } from "../ui";

const GOAL = 8;
const BLUE = { color: "#1C7ED6", colorDark: "#74C0FC" };

const tomorrow = () => {
  const day = new Date();
  return new Date(
    day.getFullYear(),
    day.getMonth(),
    day.getDate() + 1,
  ).getTime();
};

/** What the widget shows in each size after some glasses. */
const faces = (glasses: number): WidgetFace[] => {
  const url = "crosstive-example://?sample=water-widget";
  const ring = { progress: glasses / GOAL, ring: true, ...BLUE };
  const left = GOAL - glasses;
  const words = left > 0 ? `${left} glasses to go` : "Done for today";
  return [
    {
      url,
      rows: [
        { align: "center", fill: true, items: [{ ...ring, size: 64 }] },
        {
          align: "center",
          items: [{ text: `${glasses} of ${GOAL}`, size: 20, weight: "bold" }],
        },
        { align: "center", items: [{ text: "glasses today", size: 13 }] },
      ],
    },
    {
      url,
      sizes: ["medium"],
      rows: [
        {
          align: "apart",
          items: [
            { text: "Water", size: 17, weight: "bold" },
            { text: words, size: 13 },
          ],
        },
        { items: [], fill: true },
        { items: [{ text: `${glasses}`, size: 44, weight: "bold", ...BLUE }] },
        { items: [{ progress: glasses / GOAL, size: 10, ...BLUE }] },
      ],
    },
    {
      url,
      sizes: ["lock-circle"],
      rows: [{ align: "center", items: [{ ...ring, size: 56 }] }],
    },
  ];
};

/** Counts glasses of water in the app and on the Home Screen. */
export function WaterWidget() {
  const colors = useColors();
  const [glasses, setGlasses] = useState(3);
  const [placed, setPlaced] = useState<number>();
  const [message, setMessage] = useState<string>();

  const attempt = useCallback(async (step: () => Promise<unknown>) => {
    setMessage(undefined);
    try {
      await step();
      setPlaced((await Widgets.placed()).length);
    } catch (error) {
      if (!(error instanceof WidgetsError)) throw error;
      setMessage(error.message);
    }
  }, []);

  useEffect(() => {
    // At midnight the widget starts again by itself.
    const nextDay = faces(0).map((face) => ({ ...face, fromMs: tomorrow() }));
    attempt(() => Widgets.show("Water", [...faces(glasses), ...nextDay]));
  }, [attempt, glasses]);

  return (
    <Screen>
      <Card>
        <Label kind="title">Water today</Label>
        <Row label="Glasses" value={`${glasses} of ${GOAL}`} />
        <Progress value={glasses / GOAL} color={colors.blue} />
        <Button
          icon="plus"
          title="Drink a glass"
          disabled={glasses === GOAL}
          onPress={() => setGlasses(glasses + 1)}
        />
        <Button quiet title="Start again" onPress={() => setGlasses(0)} />
      </Card>
      <Card>
        <Label kind="title">On your screens</Label>
        <Row label="Widgets" value={placed === undefined ? "–" : `${placed}`} />
        {Platform.OS === "android" ? (
          <Button
            quiet
            title="Add the widget"
            onPress={() => attempt(() => Widgets.requestAddAndroid("Water"))}
          />
        ) : (
          <Label kind="muted">
            Hold the Home Screen, tap Edit, and add the widget.
          </Label>
        )}
      </Card>
      {message && <Label kind="muted">{message}</Label>}
    </Screen>
  );
}
