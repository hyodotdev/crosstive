import { useState } from "react";
import { StyleSheet, View } from "react-native";

import {
  Calendar,
  CalendarError,
  type CalendarEvent,
} from "@crosstive/calendar";

import { Button, Card, Empty, Field, Label, Screen, useColors } from "../ui";

const HOUR = 60 * 60 * 1000;

/** Tomorrow at seven in the evening. */
function tomorrowEvening(): number {
  const day = new Date();
  day.setDate(day.getDate() + 1);
  return day.setHours(19, 0, 0, 0);
}

function when(event: CalendarEvent): string {
  const start = new Date(event.startsAt);
  const day = start.toLocaleDateString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
  // An all-day event has days instead of times.
  return event.firstDay !== null
    ? day
    : `${day}, ${start.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
}

/** Adds an event in the system's form, and shows the week ahead. */
export function Agenda() {
  const colors = useColors();
  const [title, setTitle] = useState("Dinner");
  const [events, setEvents] = useState<CalendarEvent[] | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const attempt = async (action: () => Promise<string | null>) => {
    try {
      setMessage(await action());
    } catch (error) {
      if (!(error instanceof CalendarError)) {
        throw error;
      }
      setMessage(
        error.code === "permission-denied"
          ? "Allow the calendars in Settings to see your week."
          : error.message,
      );
    }
  };

  const readWeek = async () => {
    const from = Date.now();
    setEvents(await Calendar.events({ from, to: from + 7 * 24 * HOUR }));
  };

  const add = () =>
    attempt(async () => {
      const startsAt = tomorrowEvening();
      // The user reads the event and saves it, or does not.
      const saved = await Calendar.showNew({
        title,
        startsAt,
        endsAt: startsAt + 2 * HOUR,
        location: "Home",
        reminderMinutes: [30],
      });
      if (events !== null) {
        await readWeek();
      }
      // Android returns `null`: it does not tell.
      return saved === null ? null : saved ? "Saved" : "Not saved";
    });

  const showWeek = () =>
    attempt(async () => {
      await Calendar.requestPermission();
      await readWeek();
      return null;
    });

  return (
    <Screen>
      <Card>
        <Label kind="title">Tomorrow evening</Label>
        <Field value={title} onChangeText={setTitle} placeholder="What" />
        <Button
          icon="plus"
          title="Add to my calendar"
          onPress={add}
          disabled={title.trim() === ""}
        />
        {message !== null && <Label kind="muted">{message}</Label>}
      </Card>
      {events === null ? (
        <Button
          quiet
          icon="agenda"
          title="Show the week ahead"
          onPress={showWeek}
        />
      ) : events.length === 0 ? (
        <Empty icon="agenda" color={colors.blue} title="A free week">
          There is nothing in your calendars for the next seven days.
        </Empty>
      ) : (
        events.map((event) => (
          <Card key={`${event.id} ${event.startsAt}`} style={styles.event}>
            <View style={[styles.dot, { backgroundColor: colors.blue }]} />
            <View style={styles.details}>
              <Label kind="title">{event.title}</Label>
              <Label kind="muted">
                {when(event)}
                {event.location !== null && ` · ${event.location}`}
              </Label>
            </View>
          </Card>
        ))
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  event: { flexDirection: "row", alignItems: "center", padding: 14 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  details: { flex: 1, gap: 2 },
});
