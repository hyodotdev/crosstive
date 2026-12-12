import { useState } from "react";
import { StyleSheet } from "react-native";

import { Device, DeviceError } from "@crosstive/device";
import { SecureStore } from "@crosstive/secure-store";

import { platform } from "../platform";
import { Button, Card, Field, Label, Screen } from "../ui";

const KEY = "vault";

/** Browsers and Apple TV have no biometric prompt. */
const asks = platform === "ios" || platform === "android";

/** Keeps one secret, and shows it after a biometric prompt. */
export function Vault() {
  const [draft, setDraft] = useState("");
  const [secret, setSecret] = useState<string | null>(null);
  const [message, setMessage] = useState("Locked");

  const save = async () => {
    await SecureStore.set(KEY, draft);
    setDraft("");
    setSecret(null);
    setMessage("Saved and locked");
  };

  const unlock = async () => {
    try {
      if (!asks || (await Device.authenticate("Open your vault"))) {
        const stored = await SecureStore.get(KEY);
        setSecret(stored);
        setMessage(stored === null ? "The vault is empty" : "Open");
      }
    } catch (error) {
      if (!(error instanceof DeviceError)) {
        throw error;
      }
      setMessage(`Still locked: ${error.code}`);
    }
  };

  const clear = async () => {
    await SecureStore.remove(KEY);
    setSecret(null);
    setMessage("The vault is empty");
  };

  return (
    <Screen>
      <Card>
        <Label kind="title">{message}</Label>
        <Label kind="mono" style={styles.secret}>
          {secret ?? "••••••••••••"}
        </Label>
        {secret === null ? (
          <Button icon="lock" title="Unlock" onPress={unlock} />
        ) : (
          <Button quiet icon="trash" title="Delete" onPress={clear} />
        )}
      </Card>
      <Card>
        <Label kind="title">Put something in</Label>
        <Field
          value={draft}
          onChangeText={setDraft}
          placeholder="A recovery code, for example"
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry
        />
        <Button title="Save" onPress={save} disabled={draft === ""} />
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  secret: { fontSize: 22, lineHeight: 32 },
});
