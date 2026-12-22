import { useEffect, useState } from "react";
import { FlatList, StyleSheet, View } from "react-native";

import { DatePicker, DatePickerError } from "@crosstive/date-picker";
import { Kv } from "@crosstive/kv";
import { Notifications, NotificationsError } from "@crosstive/notifications";

import { toDate, toDay, toTime } from "../dateText";
import {
  Button,
  Card,
  content,
  Empty,
  Field,
  IconButton,
  Label,
  useColors,
} from "../ui";

const MINUTE = 60_000;

interface Reminder {
  /** The id Notifications gave it. */
  id: string;
  text: string;
  at: number;
}

/** Kv keeps the texts; Notifications tells which ones still wait. */
const KEY = "reminders";

const readReminders = () => JSON.parse(Kv.get(KEY) ?? "[]") as Reminder[];

/** The reminders that still wait, the next one first. */
async function readWaiting(): Promise<Reminder[]> {
  const waiting = await Notifications.scheduled();
  const reminders = readReminders()
    .filter(({ id }) => waiting.includes(id))
    .sort((a, b) => a.at - b.at);
  Kv.set(KEY, JSON.stringify(reminders));
  return reminders;
}

/** Schedules notifications, lists the ones that wait, and cancels them. */
export function Reminders() {
  const colors = useColors();
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [draft, setDraft] = useState("Water the plants");
  const [refused, setRefused] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const refresh = async () => setReminders(await readWaiting());

  useEffect(() => {
    refresh();
    const received = Notifications.onReceived(({ title }) => {
      setMessage(`It is time: ${title}`);
      refresh();
    });
    const opened = Notifications.onOpened(({ notification }) =>
      setMessage(`You tapped: ${notification.title}`),
    );
    return () => {
      received.remove();
      opened.remove();
    };
  }, []);

  const remind = async (at: number) => {
    const permission = await Notifications.requestPermission();
    setRefused(permission === "denied");
    if (permission === "denied") {
      return;
    }
    try {
      const text = draft.trim();
      const id = await Notifications.schedule({ title: text }, at);
      Kv.set(KEY, JSON.stringify([...readReminders(), { id, text, at }]));
      setMessage(null);
      await refresh();
    } catch (error) {
      if (!(error instanceof NotificationsError)) {
        throw error;
      }
      setMessage(`Not scheduled: ${error.message}`);
    }
  };

  const pickTime = async () => {
    const now = new Date();
    try {
      const picked = await DatePicker.pick({
        mode: "date-time",
        minimum: `${toDay(now)}T${toTime(now)}`,
        title: "Remind me",
        confirmText: "Schedule",
      });
      // `null` when the user cancels.
      if (picked !== null) {
        const [day, time] = picked.split("T");
        await remind(toDate(day, time).getTime());
      }
    } catch (error) {
      // A second tap while the dialog opens changes nothing.
      if (!(error instanceof DatePickerError) || error.code !== "busy") {
        throw error;
      }
    }
  };

  const cancel = async (id: string) => {
    await Notifications.cancel(id);
    await refresh();
  };

  return (
    <FlatList
      contentContainerStyle={content}
      data={reminders}
      keyExtractor={(reminder) => reminder.id}
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={
        <Card>
          <Field
            value={draft}
            onChangeText={setDraft}
            placeholder="Remind me to…"
          />
          <View style={styles.actions}>
            <Button
              quiet
              title="In a minute"
              onPress={() => remind(Date.now() + MINUTE)}
              disabled={draft.trim() === ""}
              style={styles.action}
            />
            <Button
              icon="clock"
              title="Pick a time"
              onPress={pickTime}
              disabled={draft.trim() === ""}
              style={styles.action}
            />
          </View>
          {message !== null && <Label kind="title">{message}</Label>}
          {refused && (
            <>
              <Label kind="muted">
                Notifications are off for this app, so nothing would show.
              </Label>
              <Button
                quiet
                title="Open the settings"
                onPress={() => Notifications.openSettings()}
              />
            </>
          )}
        </Card>
      }
      ListEmptyComponent={
        <Empty icon="bell" color={colors.amber} title="Nothing to remember">
          A reminder shows even when the app is closed. Android may show it a
          few minutes late.
        </Empty>
      }
      renderItem={({ item }) => (
        <Card style={styles.reminder}>
          <View style={styles.text}>
            <Label kind="title">{item.text}</Label>
            <Label kind="muted">{new Date(item.at).toLocaleString()}</Label>
          </View>
          <IconButton
            icon="trash"
            label="Cancel"
            color={colors.red}
            onPress={() => cancel(item.id)}
          />
        </Card>
      )}
    />
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  action: { flexGrow: 1 },
  reminder: { flexDirection: "row", alignItems: "center" },
  text: { flex: 1, gap: 2 },
});
