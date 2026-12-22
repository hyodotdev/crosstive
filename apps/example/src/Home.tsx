import { Fragment } from "react";
import {
  Image,
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";

import { Kv } from "@crosstive/kv";

import { platform } from "./platform";
import { groupsOf, runsHere, type Sample, samples } from "./samples";
import {
  focus,
  Icon,
  IconTile,
  Label,
  Screen,
  useColors,
  type IconName,
} from "./ui";
import { platformNames } from "./Unavailable";

/** Counts this launch in storage that survives restarts. */
export function countLaunch(): number {
  const launches = Number(Kv.get("launches") ?? 0) + 1;
  Kv.set("launches", String(launches));
  return launches;
}

/** One sample in the grid. */
function Tile({ sample, onPress }: { sample: Sample; onPress: () => void }) {
  const colors = useColors();
  const here = runsHere(sample);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed, focused }) => [
        styles.tile,
        { backgroundColor: colors.card, borderColor: colors.border },
        (pressed || !here) && styles.faded,
        focus(focused, colors),
      ]}
    >
      <IconTile name={sample.icon} color={colors[sample.tint]} />
      <Label kind="title">{sample.title}</Label>
      <Label kind="muted">
        {here ? sample.summary : `On ${platformNames(sample.platforms)}`}
      </Label>
    </Pressable>
  );
}

/** Samples in rows of equal tiles: two on a phone, more on a wide screen. */
function Grid({
  list,
  onOpen,
}: {
  list: Sample[];
  onOpen: (sample: Sample) => void;
}) {
  const { width } = useWindowDimensions();
  const columns = Platform.isTV ? 4 : width >= 600 ? 3 : 2;
  const rows = Array.from(
    { length: Math.ceil(list.length / columns) },
    (_, row) => list.slice(row * columns, (row + 1) * columns),
  );
  return (
    <View style={styles.grid}>
      {rows.map((row) => (
        <View key={row[0].id} style={styles.gridRow}>
          {row.map((sample) => (
            <Tile
              key={sample.id}
              sample={sample}
              onPress={() => onOpen(sample)}
            />
          ))}
          {Array.from({ length: columns - row.length }, (_, gap) => (
            <View key={gap} style={styles.gap} />
          ))}
        </View>
      ))}
    </View>
  );
}

/** A full-width entry of the menu. */
function Entry({
  icon,
  title,
  summary,
  onPress,
}: {
  icon: IconName;
  title: string;
  summary: string;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed, focused }) => [
        styles.entry,
        { backgroundColor: colors.card, borderColor: colors.border },
        pressed && styles.faded,
        focus(focused, colors),
      ]}
    >
      <IconTile name={icon} color={colors.muted} />
      <View style={styles.entryText}>
        <Label kind="title">{title}</Label>
        <Label kind="muted">{summary}</Label>
      </View>
      <Icon name="next" color={colors.muted} size={18} />
    </Pressable>
  );
}

/** The menu: every sample app, then the checks. */
export function Home({
  launches,
  onOpen,
  onChecks,
}: {
  launches: number;
  onOpen: (sample: Sample) => void;
  onChecks: () => void;
}) {
  const elsewhere = samples.filter((sample) => !runsHere(sample));
  return (
    <Screen>
      <View style={styles.hero}>
        <Image source={require("../assets/icon.png")} style={styles.logo} />
        <Label kind="display">Crosstive</Label>
        <Label color={useColors().muted}>
          Small apps built on the official modules. Their code is the same on
          iOS, Android, Apple TV, and the web.
        </Label>
      </View>
      {groupsOf(samples.filter(runsHere)).map(({ title, list }) => (
        <Fragment key={title}>
          <Label kind="heading" style={styles.section}>
            {title}
          </Label>
          <Grid list={list} onOpen={onOpen} />
        </Fragment>
      ))}
      {elsewhere.length > 0 && (
        <>
          <Label kind="heading" style={styles.section}>
            On other platforms
          </Label>
          <Grid list={elsewhere} onOpen={onOpen} />
        </>
      )}
      <Label kind="heading" style={styles.section}>
        Maintenance
      </Label>
      <Entry
        icon="check"
        title="Module checks"
        summary="Every conformance suite, the generator fixtures, and timings."
        onPress={onChecks}
      />
      <View style={styles.footer}>
        <Label kind="muted">{platform}</Label>
        <Label kind="muted">Launches {launches}</Label>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { gap: 6, paddingTop: 12, paddingBottom: 10 },
  logo: { width: 56, height: 56, borderRadius: 14, marginBottom: 8 },
  section: { marginTop: 14 },
  grid: { gap: 12 },
  gridRow: { flexDirection: "row", gap: 12 },
  // The padding and border of a tile, so it takes the width of one.
  gap: { flex: 1, padding: 14, borderWidth: 1, borderColor: "transparent" },
  tile: { flex: 1, gap: 6, padding: 14, borderRadius: 18, borderWidth: 1 },
  faded: { opacity: 0.6 },
  entry: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    padding: 14,
    borderRadius: 18,
    borderWidth: 1,
  },
  entryText: { flex: 1, gap: 2 },
  footer: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 12,
    marginTop: 8,
  },
});
