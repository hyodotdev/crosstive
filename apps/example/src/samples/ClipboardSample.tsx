import { useEffect, useState } from "react";
import { AppState, Image, StyleSheet, View } from "react-native";

import {
  Clipboard,
  type ClipboardContents,
  ClipboardError,
  type ClipboardErrorCode,
  type ClipboardImage,
} from "@crosstive/clipboard";
import { ImagePicker, ImagePickerError } from "@crosstive/image-picker";

import { Button, Card, Field, Label, Screen, Toggle } from "../ui";

const REASONS: Partial<Record<ClipboardErrorCode, string>> = {
  "permission-denied": "You did not let this app paste.",
  unreadable: "That file holds no picture.",
  failed: "The clipboard did not take it.",
};

/** What was pasted. */
type Pasted =
  | { kind: "text" | "html"; text: string }
  | { kind: "image"; image: ClipboardImage };

/** What the clipboard holds, or `null` where the app may not look. */
function useContents() {
  const [contents, setContents] = useState<ClipboardContents | null>(null);
  const look = () =>
    Clipboard.contents().then(setContents, () => setContents(null));
  useEffect(() => {
    look();
    const changed = Clipboard.onChanged(setContents);
    // The user copies in other apps, too.
    const returned = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        look();
      }
    });
    return () => {
      changed.remove();
      returned.remove();
    };
  }, []);
  return [contents, look] as const;
}

/** Copies text, HTML, and photos, and pastes each of them. */
export function ClipboardSample() {
  const [draft, setDraft] = useState("Meet at the harbor at nine");
  const [secret, setSecret] = useState(false);
  const [contents, look] = useContents();
  const [pasted, setPasted] = useState<Pasted | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const attempt = async (action: () => Promise<string>) => {
    try {
      setMessage(await action());
    } catch (error) {
      if (error instanceof ImagePickerError) {
        setMessage(`Nothing picked: ${error.message}`);
      } else if (error instanceof ClipboardError) {
        setMessage(REASONS[error.code] ?? error.message);
      } else {
        throw error;
      }
    }
    await look();
  };

  const copyText = () =>
    attempt(async () => {
      await Clipboard.setText(draft, { sensitive: secret });
      return secret ? "Copied as a secret" : "Copied the text";
    });

  const copyHtml = () =>
    attempt(async () => {
      await Clipboard.setHtml(`<b>${draft}</b>`, draft, { sensitive: secret });
      return "Copied in bold. An app that takes only text gets the text.";
    });

  const copyPhoto = () =>
    attempt(async () => {
      const [photo] = await ImagePicker.pick();
      if (!photo) {
        return "No photo picked";
      }
      await Clipboard.setImage(photo.uri);
      return "Copied the photo";
    });

  /** Shows what `read` finds; the user may be asked first. */
  const paste = (read: () => Promise<Pasted | null>) =>
    attempt(async () => {
      const found = await read();
      setPasted(found);
      return found ? "Pasted" : "The clipboard holds none";
    });

  const pasteText = () =>
    paste(async () => {
      const text = await Clipboard.text();
      return text === null ? null : { kind: "text", text };
    });

  const pasteHtml = () =>
    paste(async () => {
      const text = await Clipboard.html();
      return text === null ? null : { kind: "html", text };
    });

  const pastePhoto = () =>
    paste(async () => {
      const image = await Clipboard.image();
      return image && { kind: "image", image };
    });

  const clear = () =>
    attempt(async () => {
      await Clipboard.clear();
      setPasted(null);
      return "The clipboard is empty";
    });

  return (
    <Screen>
      <Card>
        <Label kind="title">Copy</Label>
        <Field value={draft} onChangeText={setDraft} multiline />
        <View style={styles.buttons}>
          <Button
            title="Text"
            onPress={copyText}
            disabled={draft === ""}
            style={styles.button}
          />
          <Button
            title="Bold"
            onPress={copyHtml}
            disabled={draft === ""}
            style={styles.button}
          />
          <Button
            icon="image"
            title="A photo"
            onPress={copyPhoto}
            style={styles.button}
          />
        </View>
        <Toggle
          label="As a secret, which a phone does not preview"
          value={secret}
          onChange={setSecret}
        />
      </Card>
      <Card>
        <Label kind="title">Paste</Label>
        <View style={styles.buttons}>
          <Button
            quiet
            title="Text"
            onPress={pasteText}
            disabled={contents?.text === false}
            style={styles.button}
          />
          <Button
            quiet
            title="HTML"
            onPress={pasteHtml}
            disabled={contents?.html === false}
            style={styles.button}
          />
          <Button
            quiet
            icon="image"
            title="Picture"
            onPress={pastePhoto}
            disabled={contents?.image === false}
            style={styles.button}
          />
        </View>
        {message !== null && <Label kind="muted">{message}</Label>}
        {pasted?.kind === "image" && (
          <>
            <Image
              source={{ uri: pasted.image.uri }}
              style={[
                styles.photo,
                { aspectRatio: pasted.image.width / pasted.image.height },
              ]}
            />
            <Label kind="muted">
              {pasted.image.width} × {pasted.image.height}
            </Label>
          </>
        )}
        {pasted?.kind === "text" && <Label kind="heading">{pasted.text}</Label>}
        {pasted?.kind === "html" && <Label kind="mono">{pasted.text}</Label>}
      </Card>
      <Button quiet icon="trash" title="Empty the clipboard" onPress={clear} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  button: { flexGrow: 1 },
  photo: { width: "100%", maxHeight: 320, borderRadius: 12 },
});
