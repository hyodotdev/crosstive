import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

import {
  Alarms,
  AlarmsError,
  type SetAlarm,
  type Weekday,
} from "@crosstive/alarms";
import { DatePicker } from "@crosstive/date-picker";

import {
  Button,
  Card,
  Empty,
  IconButton,
  Label,
  Row,
  Screen,
  Toggle,
  useColors,
} from "../ui";

const WORKDAYS: Weekday[] = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
];

function when({ state, ringsAtMs }: SetAlarm): string {
  if (state === "ringing") return "Rings now";
  if (state === "paused") return "Paused";
  if (ringsAtMs === null) return "Runs";
  const at = new Date(ringsAtMs);
  const time = at.toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
  return at.toDateString() === new Date().toDateString()
    ? time
    : `${at.toLocaleDateString([], { weekday: "short" })} ${time}`;
}

/** An alarm for the morning and a timer for tea, which ring like the phone's own. */
export function WakeUp() {
  const colors = useColors();
  const [alarms, setAlarms] = useState<SetAlarm[]>([]);
  const [workdays, setWorkdays] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!Alarms.isAvailable()) return;
    const refresh = async () => setAlarms(await Alarms.all());
    void refresh();
    const changed = Alarms.onChanged(refresh);
    return () => changed.remove();
  }, []);

  /** Asks for the permission the first time, then does what a button says. */
  const act = async (set: () => Promise<void>) => {
    try {
      if ((await Alarms.requestPermission()) !== "granted") {
        setMessage("Allow alarms in the settings first.");
        return;
      }
      await set();
      setMessage(null);
      setAlarms(await Alarms.all());
    } catch (error) {
      if (!(error instanceof AlarmsError)) throw error;
      setMessage(error.message);
    }
  };

  const wake = async () => {
    // `null` when the user cancels.
    const time = await DatePicker.pick({ mode: "time", value: "06:30" });
    if (time === null) return;
    const [hour, minute] = time.split(":").map(Number);
    await act(() =>
      Alarms.setAlarm(
        { id: "morning", title: "Wake up", snoozeMinutes: 9 },
        { hour, minute, weekdays: workdays ? WORKDAYS : undefined },
      ),
    );
  };

  if (!Alarms.isAvailable()) {
    return (
      <Empty icon="clock" color={colors.amber} title="No alarms for apps">
        They need iOS 26. Android has them in every version.
      </Empty>
    );
  }
  return (
    <Screen>
      <Card>
        <Label kind="title">Morning</Label>
        <Label kind="muted">
          Rings over the lock screen, also when this app is closed.
        </Label>
        <Toggle
          label="On workdays only"
          value={workdays}
          onChange={setWorkdays}
        />
        <Button icon="clock" title="Choose a time" onPress={wake} />
      </Card>
      <Card>
        <Label kind="title">Tea</Label>
        <Label kind="muted">The time shows on the lock screen.</Label>
        <Button
          quiet
          icon="play"
          title="Steep for 1 minute"
          onPress={() =>
            act(() =>
              Alarms.startTimer(
                { id: "tea", title: "Tea is ready", color: "#0A7A4B" },
                60,
              ),
            )
          }
        />
      </Card>
      {alarms.map((alarm) => (
        <Card key={alarm.id}>
          <Row label={alarm.title} value={when(alarm)} />
          <View style={styles.buttons}>
            {alarm.state === "counting-down" && (
              <IconButton
                icon="pause"
                label="Pause"
                color={colors.accent}
                onPress={() => Alarms.pauseTimer(alarm.id)}
              />
            )}
            {alarm.state === "paused" && (
              <IconButton
                icon="play"
                label="Go on"
                color={colors.accent}
                onPress={() => Alarms.resumeTimer(alarm.id)}
              />
            )}
            {alarm.state === "ringing" && (
              <IconButton
                icon="stop"
                label="Stop"
                color={colors.accent}
                onPress={() => Alarms.stop(alarm.id)}
              />
            )}
            <IconButton
              icon="trash"
              label="Delete"
              color={colors.accent}
              onPress={() => Alarms.remove(alarm.id)}
            />
          </View>
        </Card>
      ))}
      {message !== null && <Label kind="muted">{message}</Label>}
    </Screen>
  );
}

const styles = StyleSheet.create({
  buttons: { flexDirection: "row", gap: 14, justifyContent: "flex-end" },
});
