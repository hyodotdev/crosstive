import { useEffect, useState } from "react";

import { DocumentPicker } from "@crosstive/document-picker";
import {
  SpeechRecognition,
  SpeechRecognitionError,
} from "@crosstive/speech-recognition";

import { platform } from "../platform";
import { Button, Card, Label, Screen, Toggle } from "../ui";

/** Writes down what the user says, and what a recording says. */
export function Dictation() {
  const [text, setText] = useState("");
  const [keepsOn, setKeepsOn] = useState(false);
  const [busy, setBusy] = useState<"listening" | "reading" | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const heard = SpeechRecognition.onHeard(setText);
    return () => {
      heard.remove();
      SpeechRecognition.stop();
    };
  }, []);

  const write = async (
    what: "listening" | "reading",
    from: () => Promise<string>,
  ) => {
    setMessage(null);
    setBusy(what);
    try {
      const said = await from();
      setText(said);
      if (said === "") setMessage("Nothing was said.");
    } catch (error) {
      if (!(error instanceof SpeechRecognitionError)) throw error;
      setMessage(error.message);
    } finally {
      setBusy(null);
    }
  };

  // Without the permission, `listen` fails and says so.
  const listen = () =>
    write("listening", async () => {
      await SpeechRecognition.requestPermission();
      return SpeechRecognition.listen({ continuous: keepsOn });
    });

  const readRecording = async () => {
    const [file] = await DocumentPicker.pick({ types: ["audio/*", "video/*"] });
    if (file === undefined) return;
    await write("reading", async () => {
      const transcript = await SpeechRecognition.transcribeIOS(file.uri);
      return transcript.text;
    });
  };

  return (
    <Screen>
      <Card>
        <Label kind="title">Your words</Label>
        <Label kind={text === "" ? "muted" : "body"}>
          {text === "" ? "Tap Speak and say something." : text}
        </Label>
      </Card>
      <Toggle label="Go on over pauses" value={keepsOn} onChange={setKeepsOn} />
      <Button
        icon="microphone"
        title={busy === "listening" ? "Done" : "Speak"}
        disabled={busy === "reading"}
        onPress={busy === "listening" ? SpeechRecognition.stop : listen}
      />
      {platform === "ios" && (
        <Button
          quiet
          icon="folder"
          title={busy === "reading" ? "Reading…" : "Read a recording"}
          disabled={busy !== null}
          onPress={readRecording}
        />
      )}
      {message !== null && <Label kind="muted">{message}</Label>}
    </Screen>
  );
}
