import { useState } from "react";

import { FileSystem } from "@crosstive/file-system";
import { type Intent, Intents, IntentsError } from "@crosstive/intents";

import { Button, Card, Label, Screen } from "../ui";

/** Opens screens of the system and of other apps. */
export function SystemScreens() {
  const [message, setMessage] = useState<string | null>(null);

  const start = async (intent: Intent) => {
    setMessage(null);
    try {
      const { completed, extras } = await Intents.start(intent);
      if (completed) setMessage(`It returned ${JSON.stringify(extras)}.`);
    } catch (error) {
      if (!(error instanceof IntentsError)) throw error;
      setMessage(
        error.code === "unavailable"
          ? "No app on this device opens that."
          : error.message,
      );
    }
  };

  const openNote = async () => {
    const note = `${FileSystem.cacheDirectory()}note.txt`;
    await FileSystem.writeText(note, "Written by the Crosstive example.");
    await start({ data: note });
  };

  return (
    <Screen>
      <Card>
        <Label kind="title">Settings</Label>
        <Button
          quiet
          icon="wifi"
          title="Wi-Fi"
          onPress={() => start({ action: "android.settings.WIFI_SETTINGS" })}
        />
        <Button
          quiet
          icon="clock"
          title="Date and time"
          onPress={() => start({ action: "android.settings.DATE_SETTINGS" })}
        />
      </Card>
      <Card>
        <Label kind="title">Other apps</Label>
        <Button
          quiet
          icon="pin"
          title="Show Seoul Station on a map"
          onPress={() => start({ data: "geo:0,0?q=Seoul+Station" })}
        />
        <Button quiet icon="note" title="Open a text file" onPress={openNote} />
        <Button
          quiet
          icon="speaker"
          title="Choose a ringtone"
          onPress={() =>
            start({ action: "android.intent.action.RINGTONE_PICKER" })
          }
        />
      </Card>
      {message !== null && <Label kind="muted">{message}</Label>}
    </Screen>
  );
}
