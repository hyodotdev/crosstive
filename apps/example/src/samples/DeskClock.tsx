import { useEffect, useState } from "react";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";

import { KeepAwake, KeepAwakeError } from "@crosstive/keep-awake";
import {
  type Orientation,
  ScreenOrientation,
  ScreenOrientationError,
} from "@crosstive/screen-orientation";
import { SystemUi } from "@crosstive/system-ui";

import { platform } from "../platform";
import { Button, Card, Label, Row, Screen, Toggle, useColors } from "../ui";

const TAG = "desk-clock";

const BACKDROPS = {
  Ink: "#1D1B18",
  Rust: "#A83C0D",
  Forest: "#0B5A40",
  Sea: "#0F4C75",
  Plum: "#5B2A86",
};
type Backdrop = keyof typeof BACKDROPS;

const NAMES: Record<Orientation, string> = {
  portrait: "Upright",
  "portrait-down": "Upside down",
  "landscape-left": "On its left side",
  "landscape-right": "On its right side",
};

function useNow() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(tick);
  }, []);
  return now;
}

/** Keeps the screen on while `on`. Returns `false` where it cannot. */
function useKeepAwake(on: boolean) {
  const [works, setWorks] = useState(true);
  useEffect(() => {
    if (!on) {
      return;
    }
    KeepAwake.activate(TAG).then(
      () => setWorks(true),
      (error) => {
        if (!(error instanceof KeepAwakeError)) {
          throw error;
        }
        setWorks(false);
      },
    );
    return () => {
      KeepAwake.deactivate(TAG);
    };
  }, [on]);
  return works;
}

/** Turns the screen on its side and back, where it may turn. */
function useTurning() {
  const [orientation, setOrientation] = useState<Orientation | null>(null);
  const [turned, setTurned] = useState(false);
  const [works, setWorks] = useState(true);
  useEffect(() => {
    ScreenOrientation.orientation().then(setOrientation);
    ScreenOrientation.supports("any-landscape").then(setWorks);
    const changed = ScreenOrientation.onChanged((change) =>
      setOrientation(change.orientation),
    );
    return () => {
      changed.remove();
      // The next screen turns as it likes.
      ScreenOrientation.unlock();
    };
  }, []);
  const turn = async () => {
    try {
      await ScreenOrientation.lock(turned ? "portrait" : "any-landscape");
      setTurned(!turned);
    } catch (error) {
      if (!(error instanceof ScreenOrientationError)) {
        throw error;
      }
      setWorks(false);
    }
  };
  return { orientation, turned, works, turn };
}

/** A large clock for a phone that stands on a desk. */
export function DeskClock() {
  const { background, border } = useColors();
  const { width } = useWindowDimensions();
  const now = useNow();
  const [backdrop, setBackdrop] = useState<Backdrop>("Ink");
  const [awake, setAwake] = useState(true);
  const clockSize = Math.min(width, 640) / 5.5;
  const staysOn = useKeepAwake(awake);
  const { orientation, turned, works, turn } = useTurning();
  const color = BACKDROPS[backdrop];

  // The system draws this color behind the app, as while the screen turns.
  useEffect(() => {
    SystemUi.setBackgroundColor(color);
    return () => SystemUi.setBackgroundColor(background);
  }, [color, background]);

  return (
    <Screen>
      <View style={[styles.clock, { backgroundColor: color }]}>
        <Label
          color="#FFFFFF"
          numberOfLines={1}
          style={[
            styles.time,
            { fontSize: clockSize, lineHeight: clockSize * 1.2 },
          ]}
        >
          {now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
        </Label>
        <Label color="#FFFFFF">
          {now.toLocaleDateString([], {
            weekday: "long",
            month: "long",
            day: "numeric",
          })}
        </Label>
      </View>
      <View style={styles.backdrops}>
        {(Object.keys(BACKDROPS) as Backdrop[]).map((name) => (
          <Pressable
            key={name}
            accessibilityRole="button"
            accessibilityLabel={name}
            accessibilityState={{ selected: name === backdrop }}
            onPress={() => setBackdrop(name)}
            style={[
              styles.backdrop,
              { backgroundColor: BACKDROPS[name], borderColor: border },
              name === backdrop && styles.chosen,
            ]}
          />
        ))}
      </View>
      <Label kind="muted" style={styles.centered}>
        The same color is behind the app: pull a page past its end to see it.
      </Label>
      <Card>
        <Toggle label="Keep the screen on" value={awake} onChange={setAwake} />
        {awake && !staysOn && (
          <Label kind="muted">
            This browser lets the screen turn off by itself.
          </Label>
        )}
        {orientation !== null && (
          <Row label="The screen is" value={NAMES[orientation]} />
        )}
        <Button
          quiet
          icon="refresh"
          title={turned ? "Turn it back" : "Turn it on its side"}
          onPress={turn}
          disabled={!works}
        />
        {!works && (
          <Label kind="muted">
            {platform === "web"
              ? "A browser turns only a page in full screen, and only on a phone."
              : "This device, or the app's crosstive.json, keeps the screen as it is."}
          </Label>
        )}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  clock: {
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 44,
    borderRadius: 24,
  },
  time: { fontWeight: "200", fontVariant: ["tabular-nums"] },
  backdrops: { flexDirection: "row", justifyContent: "center", gap: 14 },
  backdrop: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 3,
  },
  chosen: { borderColor: "#F08A4B" },
  centered: { textAlign: "center" },
});
