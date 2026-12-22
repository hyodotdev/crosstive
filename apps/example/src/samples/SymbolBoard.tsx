import { useState } from "react";

import {
  type SymbolAnimation,
  Symbols,
  SymbolView,
  type SymbolViewProps,
} from "@crosstive/symbols";
import { StyleSheet, View } from "react-native";

import { platform } from "../platform";
import { Card, Empty, Label, Screen, Segmented, useColors } from "../ui";

const looks: (Pick<SymbolViewProps, "name" | "colors" | "rendering"> & {
  label: string;
})[] = [
  { label: "One color", name: "heart.fill", colors: ["#E0245E"] },
  {
    label: "Hierarchical",
    name: "square.stack.3d.up.fill",
    colors: ["#0A84FF"],
    rendering: "hierarchical",
  },
  {
    label: "Palette",
    name: "person.crop.circle.badge.plus",
    colors: ["#34C759", "#8E8E93"],
    rendering: "palette",
  },
  { label: "Its own", name: "paintpalette.fill", rendering: "multicolor" },
];

const movements: SymbolAnimation[][] = [
  ["pulse", "variable-color", "breathe"],
  ["rotate", "wiggle", "bounce"],
];

/** Apple's symbols in each way to color them, and one that moves. */
export function SymbolBoard() {
  const colors = useColors();
  const [animation, setAnimation] = useState<SymbolAnimation>("pulse");

  if (platform !== "ios" && platform !== "tvos") {
    return (
      <Screen>
        <Empty icon="sparkle" color={colors.violet} title="Apple's symbols">
          Apple allows SF Symbols on iPhone, iPad, and Apple TV only.
        </Empty>
      </Screen>
    );
  }

  return (
    <Screen>
      <Card>
        <Label kind="heading">Colors</Label>
        <View style={styles.row}>
          {looks.map(({ label, ...look }) => (
            <View key={label} style={styles.cell}>
              <SymbolView {...look} size={34} style={styles.symbol} />
              <Label kind="muted">{label}</Label>
            </View>
          ))}
        </View>
      </Card>
      <Card>
        <Label kind="heading">Levels</Label>
        <View style={styles.row}>
          {[0, 0.3, 0.6, 1].map((level) => (
            <View key={level} style={styles.cell}>
              <SymbolView
                name="speaker.wave.3.fill"
                level={level}
                size={30}
                style={styles.symbol}
              />
              <Label kind="muted">{`${level * 100}%`}</Label>
            </View>
          ))}
        </View>
      </Card>
      <Card>
        <Label kind="heading">Movement</Label>
        <SymbolView
          name={Symbols.exists("fan.fill") ? "fan.fill" : "gear"}
          colors={[colors.blue]}
          size={56}
          weight="semibold"
          animation={animation}
          style={styles.moving}
        />
        {movements.map((options) => (
          <Segmented
            key={options[0]}
            options={options}
            value={animation}
            onChange={setAnimation}
          />
        ))}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", justifyContent: "space-between" },
  cell: { alignItems: "center", gap: 4 },
  symbol: { width: 56, height: 48 },
  moving: { width: "100%", height: 96 },
});
