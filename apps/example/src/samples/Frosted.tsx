import { useState } from "react";
import { Image, Pressable, ScrollView, StyleSheet, View } from "react-native";

import {
  BlurView,
  type EffectTint,
  GlassView,
  VisualEffects,
} from "@crosstive/visual-effects";

import { Card, Icon, Label, Row, Screen, Segmented } from "../ui";

const PICTURES = [
  require("../../assets/pictures/aurora.jpg"),
  require("../../assets/pictures/meadow.jpg"),
  require("../../assets/pictures/canyon.jpg"),
];
const EFFECTS = ["blur", "glass", "clear"] as const;
const TINTS: readonly EffectTint[] = ["system", "light", "dark"];
const STRENGTHS = [0.2, 0.5, 1];

/** Photos that scroll under a caption and a floating button. */
export function Frosted() {
  const [effect, setEffect] = useState<(typeof EFFECTS)[number]>("blur");
  const [tint, setTint] = useState<EffectTint>("dark");
  const [intensity, setIntensity] = useState(0.5);
  const [liked, setLiked] = useState(false);
  const color = tint === "light" ? "#1D1B18" : "#FFFFFF";
  // One of the two lies under the content that goes on top.
  const backdrop =
    effect === "blur" ? (
      <BlurView
        style={[StyleSheet.absoluteFill, styles.round]}
        intensity={intensity}
        tint={tint}
      />
    ) : (
      <GlassView
        style={[StyleSheet.absoluteFill, styles.round]}
        variant={effect === "clear" ? "clear" : "regular"}
        tint={tint}
        interactive
      />
    );

  return (
    <Screen>
      <View style={styles.stage}>
        <ScrollView nestedScrollEnabled showsVerticalScrollIndicator={false}>
          {PICTURES.map((picture, index) => (
            <Image key={index} source={picture} style={styles.picture} />
          ))}
        </ScrollView>
        <View style={styles.bar}>
          {backdrop}
          <View style={styles.caption}>
            <Label kind="title" color={color}>
              Three places
            </Label>
            <Label color={color}>Scroll the photos behind this</Label>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={liked ? "Unlike" : "Like"}
            hitSlop={12}
            onPress={() => setLiked(!liked)}
          >
            <Icon name="star" color={liked ? "#F5B83D" : color} />
          </Pressable>
        </View>
      </View>
      <Card>
        <Segmented
          options={EFFECTS}
          value={effect}
          onChange={setEffect}
          labelOf={(option) =>
            ({ blur: "Blur", glass: "Glass", clear: "Clear glass" })[option]
          }
        />
        <Segmented
          options={TINTS}
          value={tint}
          onChange={setTint}
          labelOf={(option) =>
            ({ system: "System", light: "Light", dark: "Dark" })[option]
          }
        />
        {effect === "blur" && (
          <Segmented
            options={STRENGTHS}
            value={intensity}
            onChange={setIntensity}
            labelOf={(option) => `${option * 100}%`}
          />
        )}
        <Row
          label="Liquid Glass"
          value={VisualEffects.isGlassAvailable() ? "Yes" : "Drawn as a blur"}
        />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  stage: { height: 420, borderRadius: 24, overflow: "hidden" },
  picture: { width: "100%", height: 300 },
  round: { borderRadius: 22 },
  bar: {
    position: "absolute",
    left: 16,
    right: 16,
    bottom: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 16,
  },
  caption: { flex: 1, gap: 2 },
});
