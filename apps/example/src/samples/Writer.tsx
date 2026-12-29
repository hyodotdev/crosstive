import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

import {
  OnDeviceAi,
  OnDeviceAiError,
  type AiAvailability,
} from "@crosstive/on-device-ai";

import {
  Button,
  Card,
  Empty,
  Field,
  Label,
  Progress,
  Screen,
  Segmented,
  useColors,
} from "../ui";

const DRAFT =
  "hey, the delivery didnt came yesterday and nobody told us. we waited all day and the party is on saturday so we really need the chairs before that. can you check whats going on";

/** What the model can do with the text. */
const TASKS = {
  Fix: (text: string) => OnDeviceAi.proofread(text),
  Polite: (text: string) => OnDeviceAi.rewrite(text, "professional"),
  Shorter: (text: string) => OnDeviceAi.rewrite(text, "shorter"),
  Points: async (text: string) =>
    (await OnDeviceAi.summarize(text)).map((point) => `• ${point}`).join("\n"),
  Reply: (text: string) =>
    OnDeviceAi.generate(text, {
      instructions:
        "You answer messages for a furniture rental. Write a short, kind reply. Promise nothing.",
    }),
};
type Task = keyof typeof TASKS;

const MISSING: Partial<Record<AiAvailability, string>> = {
  downloading: "The model is being downloaded. Come back in a few minutes.",
  "turned-off": "Turn on Apple Intelligence in Settings to use this.",
  unavailable: "This device or browser has no language model.",
};

/** Edits and answers a message with the model inside the device. */
export function Writer() {
  const colors = useColors();
  const [availability, setAvailability] = useState<AiAvailability | null>(null);
  const [downloaded, setDownloaded] = useState<number | null>(null);
  const [draft, setDraft] = useState(DRAFT);
  const [task, setTask] = useState<Task>("Fix");
  const [answer, setAnswer] = useState("");
  const [writing, setWriting] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    OnDeviceAi.availability().then(setAvailability);
    const subscriptions = [
      OnDeviceAi.onTextChanged(({ text }) => setAnswer(text)),
      OnDeviceAi.onDownloadProgressed(({ progress }) =>
        setDownloaded(progress),
      ),
    ];
    return () => {
      subscriptions.forEach((subscription) => subscription.remove());
      OnDeviceAi.cancel();
    };
  }, []);

  /** Runs a call and says why it failed. */
  const attempt = async (work: () => Promise<void>) => {
    setMessage(null);
    try {
      await work();
    } catch (error) {
      if (!(error instanceof OnDeviceAiError)) throw error;
      if (error.code !== "cancelled") setMessage(error.message);
    }
  };

  const download = async () => {
    setDownloaded(0);
    await attempt(() => OnDeviceAi.prepare());
    setDownloaded(null);
    setAvailability(await OnDeviceAi.availability());
  };

  const write = async () => {
    setAnswer("");
    setWriting(true);
    await attempt(async () => setAnswer(await TASKS[task](draft)));
    setWriting(false);
  };

  if (availability === null) return <Screen>{null}</Screen>;
  if (availability === "downloadable") {
    return (
      <Screen>
        <Card>
          <Label kind="title">A language model for this device</Label>
          <Label kind="muted">
            It is downloaded once. After that, everything you write here stays
            on the device.
          </Label>
          {downloaded === null ? (
            <Button icon="download" title="Download" onPress={download} />
          ) : (
            <Progress value={downloaded} color={colors.accent} />
          )}
          {message !== null && <Label kind="muted">{message}</Label>}
        </Card>
      </Screen>
    );
  }
  if (availability !== "available") {
    return (
      <Screen>
        <Empty icon="sparkle" color={colors.violet} title="No model here">
          {MISSING[availability]}
        </Empty>
      </Screen>
    );
  }
  return (
    <Screen>
      <Card>
        <Field
          value={draft}
          onChangeText={setDraft}
          placeholder="A message"
          multiline
          style={styles.input}
        />
        <Segmented
          options={Object.keys(TASKS) as Task[]}
          value={task}
          onChange={setTask}
        />
        {writing ? (
          <Button
            icon="stop"
            title="Stop"
            onPress={() => OnDeviceAi.cancel()}
          />
        ) : (
          <Button
            icon="sparkle"
            title="Write"
            onPress={write}
            disabled={draft.trim() === ""}
          />
        )}
        {message !== null && <Label kind="muted">{message}</Label>}
      </Card>
      {answer !== "" && (
        <Card>
          <Label selectable style={styles.answer}>
            {answer}
          </Label>
          {!writing && (
            <View style={styles.actions}>
              <Button
                quiet
                icon="note"
                title="Use this text"
                onPress={() => setDraft(answer)}
              />
            </View>
          )}
        </Card>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  input: { minHeight: 130, textAlignVertical: "top" },
  answer: { lineHeight: 24 },
  actions: { alignItems: "flex-start" },
});
