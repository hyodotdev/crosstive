import { useEffect, useState } from "react";
import { AppState, Platform } from "react-native";

import { Nfc, NfcError, type NfcState, type NfcTag } from "@crosstive/nfc";

import {
  Button,
  Card,
  Empty,
  Field,
  Label,
  Row,
  Screen,
  useColors,
} from "../ui";

/** Reads a tag, and puts a link on one, which a phone then opens by itself. */
export function TagWriter() {
  const colors = useColors();
  const [state, setState] = useState<NfcState>();
  const [link, setLink] = useState("https://crosstive.hyo.dev");
  const [waiting, setWaiting] = useState(false);
  const [tag, setTag] = useState<NfcTag>();
  const [message, setMessage] = useState<string>();

  useEffect(() => {
    const look = () => void Nfc.state().then(setState);
    look();
    // The user turns NFC on in the settings.
    const returned = AppState.addEventListener("change", look);
    return () => {
      returned.remove();
      void Nfc.close();
    };
  }, []);

  const attempt = async (step: () => Promise<void>) => {
    setMessage(undefined);
    setWaiting(true);
    try {
      await step();
    } catch (error) {
      if (!(error instanceof NfcError)) throw error;
      setMessage(error.message);
    } finally {
      setWaiting(false);
    }
  };

  const read = () =>
    attempt(async () => setTag((await Nfc.read()) ?? undefined));

  const write = () =>
    attempt(async () => {
      const before = await Nfc.write([{ url: link }], {
        doneMessageIOS: "The link is on the tag",
      });
      if (before) {
        setMessage("The link is on the tag. Hold it to any phone.");
      }
    });

  if (state === "unavailable")
    return (
      <Empty icon="phone" color={colors.muted} title="No NFC here">
        Reading tags needs a phone with NFC. In a browser, Chrome on Android.
      </Empty>
    );
  if (state === "off")
    return (
      <Screen>
        <Empty icon="phone" color={colors.accent} title="NFC is off">
          Turn it on in the settings, then come back.
        </Empty>
        {Platform.OS === "android" && (
          <Button title="Open settings" onPress={Nfc.openSettingsAndroid} />
        )}
      </Screen>
    );
  if (waiting)
    return (
      <Screen>
        <Empty
          icon="phone"
          color={colors.accent}
          title="Hold a tag to the phone"
        >
          Keep it there until this screen changes.
        </Empty>
        <Button quiet title="Cancel" onPress={() => Nfc.close()} />
      </Screen>
    );
  return (
    <Screen>
      <Card>
        <Field value={link} onChangeText={setLink} autoCapitalize="none" />
        <Button icon="upload" title="Write to a tag" onPress={write} />
      </Card>
      <Button quiet icon="download" title="Read a tag" onPress={read} />
      {message && <Label kind="muted">{message}</Label>}
      {tag && (
        <Card>
          <Row label="Number" value={tag.id ?? "Not told"} />
          <Row label="Room" value={`${tag.capacity} bytes`} />
          <Row label="Can be written" value={tag.writable ? "Yes" : "No"} />
          {tag.records.map(({ kind, text, url }, index) => (
            <Row key={index} label={kind} value={text ?? url ?? "Data"} />
          ))}
        </Card>
      )}
    </Screen>
  );
}
