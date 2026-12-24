import { useState } from "react";
import { Platform, StyleSheet, useColorScheme } from "react-native";

import {
  DatePicker,
  DatePickerError,
  DatePickerView,
} from "@crosstive/date-picker";

import { toDate, toDay, toTime } from "../dateText";
import { Button, Card, Label, Row, Screen, useColors } from "../ui";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const count = (number: number, unit: string) =>
  `${number} ${unit}${number === 1 ? "" : "s"}`;

/** `2 days, 3 hours, and 4 minutes`, or that the moment has passed. */
function until(moment: Date): string {
  const left = moment.getTime() - Date.now();
  if (left <= 0) {
    return "It has passed";
  }
  const minutes = Math.ceil(left / MINUTE);
  const parts = [
    count(Math.floor(minutes / 1440), "day"),
    count(Math.floor((minutes % 1440) / 60), "hour"),
    count(minutes % 60, "minute"),
  ].filter((part) => !part.startsWith("0 "));
  return `In ${parts.join(", ")}`;
}

/** A day from the view in the screen, and a time from the system's dialog. */
export function DateAndTime() {
  const colors = useColors();
  const dark = useColorScheme() === "dark";
  const [day, setDay] = useState(() => toDay(new Date(Date.now() + DAY)));
  const [time, setTime] = useState(() => toTime(new Date()));
  const moment = toDate(day, time);

  const pickTime = async () => {
    try {
      const picked = await DatePicker.pick({
        mode: "time",
        value: time,
        title: "What time?",
      });
      // `null` when the user cancels.
      if (picked !== null) {
        setTime(picked);
      }
    } catch (error) {
      // A second tap while the dialog opens changes nothing.
      if (!(error instanceof DatePickerError) || error.code !== "busy") {
        throw error;
      }
    }
  };

  return (
    <Screen>
      <Card>
        <Label kind="heading">{until(moment)}</Label>
        <Row label="Day" value={moment.toLocaleDateString()} />
        <Row
          label="Time"
          value={moment.toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          })}
        />
      </Card>
      <Card>
        <Label kind="title">Pick a day</Label>
        <DatePickerView
          mode="date"
          display="inline"
          value={day}
          minimum={toDay(new Date())}
          accentColor={colors.accent}
          appearance={dark ? "dark" : "light"}
          onChanged={({ value }) => setDay(value)}
          style={styles.calendar}
        />
      </Card>
      <Button icon="clock" title="Pick a time" onPress={pickTime} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  // The view does not grow to fit; each system draws its picker in its own size.
  calendar: {
    height: Platform.select({ ios: 340, android: 460, default: 44 }),
  },
});
