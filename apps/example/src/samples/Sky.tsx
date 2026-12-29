import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

import { MeshGradientView } from "@crosstive/visual-effects";

import { Label, Segmented } from "../ui";

const SKIES = {
  Dawn: "#2B2D5B #5B4A8A #8A5A9A #E58A8A #F7B58F #F2A0A6 #FFE0B0 #FFD08A #FFC4A0",
  Noon: "#2F80ED #3F92F5 #2F80ED #6FB7FF #9AD0FF #6FB7FF #CDE9FF #EAF6FF #D6EEFF",
  Dusk: "#1B1B4B #3A2468 #1F2A5E #A23B72 #E4572E #8E3B7A #FFB347 #FF7E5F #F9A65A",
  Night:
    "#050B1F #0B1538 #070E27 #14224F #1D3A6B #101C44 #1C4E6E #2A7A78 #16405F",
};
type Hour = keyof typeof SKIES;
const HOURS = Object.keys(SKIES) as Hour[];

/** Bends the middle of the sky a little, another way each time. */
function points(turn: number) {
  const x = 0.5 + 0.22 * Math.sin(turn * 2);
  const y = 0.5 + 0.18 * Math.cos(turn * 3);
  return [
    { x: 0, y: 0 },
    { x: 0.5, y: 0 },
    { x: 1, y: 0 },
    { x: 0, y: 1 - y },
    { x, y },
    { x: 1, y: y + 0.05 },
    { x: 0, y: 1 },
    { x: 0.5, y: 1 },
    { x: 1, y: 1 },
  ];
}

/** A sky whose colors drift, and change with the time of day. */
export function Sky() {
  const [hour, setHour] = useState<Hour>("Dusk");
  const [turn, setTurn] = useState(0);

  useEffect(() => {
    const drift = setInterval(() => setTurn((last) => last + 1), 3000);
    return () => clearInterval(drift);
  }, []);

  return (
    <View style={styles.sky}>
      <MeshGradientView
        style={StyleSheet.absoluteFill}
        columns={3}
        colors={SKIES[hour].split(" ")}
        points={points(turn)}
        transitionMs={3000}
      />
      <Label kind="display" color="#FFFFFF" style={styles.title}>
        {hour}
      </Label>
      <Segmented options={HOURS} value={hour} onChange={setHour} />
    </View>
  );
}

const styles = StyleSheet.create({
  sky: { flex: 1, justifyContent: "flex-end", gap: 20, padding: 20 },
  title: { fontSize: 56, lineHeight: 64, fontWeight: "700" },
});
