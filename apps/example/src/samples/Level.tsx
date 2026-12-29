import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

import { type Attitude, Sensors, SensorsError } from "@crosstive/sensors";

import { platform } from "../platform";
import { Button, Card, Empty, Label, Row, Screen, useColors } from "../ui";

const SIZE = 260;
const BUBBLE = 56;
/** The bubble reaches the rim at this many degrees. */
const FULL = 30;

const degrees = (radians: number) => (radians * 180) / Math.PI;
/** Where the bubble is for an angle: away from the side that is down. */
const offset = (angle: number) =>
  (Math.min(FULL, Math.max(-FULL, angle)) / FULL) * ((SIZE - BUBBLE) / 2);

/** Listens while the screen is open, once the user allowed it. */
function useAttitude(allowed: boolean): Attitude | null {
  const [attitude, setAttitude] = useState<Attitude | null>(null);
  useEffect(() => {
    if (!allowed) {
      return;
    }
    Sensors.setInterval("attitude", 33);
    const subscription = Sensors.onAttitudeChanged(setAttitude);
    return () => subscription.remove();
  }, [allowed]);
  return attitude;
}

/** Counts your steps from now on, where the device can. */
function StepCounter() {
  const [steps, setSteps] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const counting = steps !== null;
  useEffect(() => {
    if (!counting) {
      return;
    }
    const subscription = Sensors.onStepped(({ count }) => setSteps(count));
    return () => subscription.remove();
  }, [counting]);

  const start = async () => {
    try {
      if (!(await Sensors.isAvailable("step-counter"))) {
        setMessage("This device does not count steps.");
      } else if (
        (await Sensors.requestPermission("step-counter")) === "granted"
      ) {
        setSteps(0);
      } else {
        setMessage("Allow it in Settings to count your steps.");
      }
    } catch (error) {
      if (!(error instanceof SensorsError)) {
        throw error;
      }
      setMessage(error.message);
    }
  };
  return (
    <Card>
      <Label kind="title">Steps</Label>
      {counting ? (
        <Label kind="display">{steps}</Label>
      ) : (
        <Button quiet title="Count from now" onPress={start} />
      )}
      <Label kind="muted">
        {message ?? "Walk around. The counter reports every few steps."}
      </Label>
    </Card>
  );
}

/** How bright the room is. Only Android tells. */
function RoomLight() {
  const [lux, setLux] = useState<number | null>(null);
  useEffect(() => {
    const subscription = Sensors.onLightChangedAndroid((light) =>
      setLux(light.lux),
    );
    return () => subscription.remove();
  }, []);
  return (
    <Card>
      <Row
        label="Light on the screen"
        value={lux === null ? "No reading" : `${Math.round(lux)} lux`}
      />
      <Label kind="muted">Cover the top of the phone, and it drops.</Label>
    </Card>
  );
}

/** Whether something is close to the front of the phone. Listens on request: iOS turns the screen off. */
function Nearness() {
  const [on, setOn] = useState(false);
  const [near, setNear] = useState<boolean | null>(null);
  const [message, setMessage] = useState(
    "A phone knows when you hold it to your ear.",
  );
  useEffect(() => {
    if (!on) {
      return;
    }
    const subscription = Sensors.onProximityChanged(({ near }) =>
      setNear(near),
    );
    return () => subscription.remove();
  }, [on]);

  const toggle = async () => {
    if (await Sensors.isAvailable("proximity")) {
      setOn(!on);
      setNear(null);
    } else {
      setMessage("This device cannot tell. A phone can.");
    }
  };
  return (
    <Card>
      <Row
        label="Close to the screen"
        value={near === null ? "Not listening" : near ? "Yes" : "No"}
      />
      <Label kind="muted">{message}</Label>
      <Button quiet title={on ? "Stop" : "Listen"} onPress={toggle} />
    </Card>
  );
}

/** A spirit level: lay the device on a table and see how flat it is. */
export function Level() {
  const colors = useColors();
  const [state, setState] = useState<"off" | "on" | "missing" | "denied">(
    "off",
  );
  const attitude = useAttitude(state === "on");

  const start = async () => {
    if (!(await Sensors.isAvailable("attitude"))) {
      setState("missing");
      return;
    }
    // Only Safari on an iPhone asks, and only after a tap.
    const access = await Sensors.requestPermission("attitude");
    setState(access === "granted" ? "on" : "denied");
  };
  useEffect(() => {
    if (platform !== "web") {
      start();
    }
  }, []);

  if (state === "missing" || state === "denied") {
    return (
      <Empty icon="level" color={colors.green} title="No level here">
        {state === "missing"
          ? "This device cannot tell how it is held. A phone can."
          : "The browser may not read the motion of this device."}
      </Empty>
    );
  }
  const pitch = degrees(attitude?.pitch ?? 0);
  const roll = degrees(attitude?.roll ?? 0);
  const flat = attitude !== null && Math.abs(pitch) < 1 && Math.abs(roll) < 1;
  const ink = flat ? colors.green : colors.amber;
  return (
    <Screen>
      <View style={[styles.dial, { borderColor: ink }]}>
        <View style={[styles.target, { borderColor: colors.border }]} />
        <View
          style={[
            styles.bubble,
            {
              backgroundColor: ink,
              transform: [
                { translateX: offset(-roll) },
                { translateY: offset(-pitch) },
              ],
            },
          ]}
        />
      </View>
      <Label kind="heading" style={styles.centered}>
        {state === "off"
          ? "Lay the device on a table"
          : attitude === null
            ? platform === "web"
              ? "No reading yet. A computer has no such sensor."
              : "Waiting for the sensor"
            : flat
              ? "Level"
              : "Not level"}
      </Label>
      {state === "off" && platform === "web" && (
        <Button title="Start" onPress={start} />
      )}
      <Card>
        <Row label="Front to back" value={`${pitch.toFixed(1)}°`} />
        <Row label="Side to side" value={`${roll.toFixed(1)}°`} />
      </Card>
      {platform !== "web" && <StepCounter />}
      {platform === "android" && <RoomLight />}
      {platform !== "web" && <Nearness />}
    </Screen>
  );
}

const styles = StyleSheet.create({
  dial: {
    width: SIZE,
    height: SIZE,
    borderRadius: SIZE / 2,
    borderWidth: 3,
    alignSelf: "center",
    alignItems: "center",
    justifyContent: "center",
    marginVertical: 12,
  },
  target: {
    position: "absolute",
    width: BUBBLE + 12,
    height: BUBBLE + 12,
    borderRadius: (BUBBLE + 12) / 2,
    borderWidth: 2,
  },
  bubble: { width: BUBBLE, height: BUBBLE, borderRadius: BUBBLE / 2 },
  centered: { textAlign: "center" },
});
