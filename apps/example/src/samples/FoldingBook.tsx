import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

import { Foldable, type FoldState } from "@crosstive/foldable";

import { Card, Label, Row, Screen, Segmented, useColors } from "../ui";

type Look = "device" | "book" | "laptop";

/** What a bent phone says, for one that does not fold. */
const PRETENDED: Record<Exclude<Look, "device">, FoldState> = {
  book: {
    posture: "half-open",
    angle: 120,
    fold: {
      direction: "vertical",
      x: 180,
      y: 0,
      width: 0,
      height: 780,
      partsWindow: true,
    },
  },
  laptop: {
    posture: "half-open",
    angle: 100,
    fold: {
      direction: "horizontal",
      x: 0,
      y: 390,
      width: 360,
      height: 0,
      partsWindow: true,
    },
  },
};

const LOOKS = {
  device: "This device",
  book: "A book",
  laptop: "A laptop",
};

const POSTURES = { closed: "Closed", "half-open": "Half open", flat: "Flat" };

/** A story with its picture, on one page or on both sides of the fold. */
export function FoldingBook() {
  const colors = useColors();
  const [device, setDevice] = useState<FoldState | null>(null);
  const [look, setLook] = useState<Look>("device");

  useEffect(() => {
    const changed = Foldable.onChanged(({ state }) => setDevice(state));
    void Foldable.state().then(setDevice);
    return () => changed.remove();
  }, []);

  const state = look === "device" ? device : PRETENDED[look];
  const fold = state?.fold?.partsWindow ? state.fold : null;
  const besides = fold?.direction === "vertical";

  return (
    <Screen>
      <Segmented
        options={["device", "book", "laptop"] as const}
        value={look}
        onChange={setLook}
        labelOf={(option) => LOOKS[option]}
      />
      <View style={[styles.book, besides && styles.besides]}>
        <View
          style={[styles.page, styles.sky, { backgroundColor: colors.blue }]}
        >
          <View style={styles.moon} />
        </View>
        {fold && (
          <View
            style={[
              besides ? styles.upright : styles.across,
              { backgroundColor: colors.border },
            ]}
          />
        )}
        <View style={[styles.page, { backgroundColor: colors.card }]}>
          <Label kind="title">The moon&apos;s boat</Label>
          <Label kind="muted">
            Every night the moon rowed over the sea, and no one on the shore
            asked where it slept.
          </Label>
        </View>
      </View>
      <Card>
        <Row label="Open" value={state ? POSTURES[state.posture] : "–"} />
        <Row
          label="Angle"
          value={state?.angle != null ? `${state.angle}°` : "–"}
        />
        <Row
          label="Fold"
          value={
            state?.fold
              ? state.fold.direction === "vertical"
                ? "Top to bottom"
                : "Left to right"
              : "None in the window"
          }
        />
      </Card>
      {look === "device" && !device && (
        <Label kind="muted">
          This device does not fold. Choose a book or a laptop to see the pages
          of one that does.
        </Label>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  book: { height: 320, borderRadius: 20, overflow: "hidden" },
  besides: { flexDirection: "row" },
  page: { flex: 1, padding: 20, gap: 8, justifyContent: "center" },
  sky: { alignItems: "center" },
  moon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: "#FFF3D6",
  },
  upright: { width: 6 },
  across: { height: 6 },
});
