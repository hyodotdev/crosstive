import { useEffect, useState } from "react";
import { StyleSheet, TextInput } from "react-native";

import { DocumentPicker } from "@crosstive/document-picker";
import {
  AddPassButton,
  WalletPasses,
  WalletPassesError,
} from "@crosstive/wallet-passes";

import { platform } from "../platform";
import { Button, Card, Label, Row, Screen, useColors } from "../ui";

/** Adds a pass that the user has to the phone's wallet. */
export function WalletPass() {
  const colors = useColors();
  const [canAdd, setCanAdd] = useState<boolean>();
  const [token, setToken] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    void WalletPasses.canAdd().then(setCanAdd);
  }, []);

  const add = async (open: () => Promise<boolean>) => {
    try {
      setMessage((await open()) ? "It is in the wallet." : "Not added.");
    } catch (error) {
      if (!(error instanceof WalletPassesError)) throw error;
      setMessage(error.message);
    }
  };

  const addFile = async () => {
    // Empty when the user closes the picker.
    const [file] = await DocumentPicker.pick();
    if (file && platform === "ios") {
      await add(() => WalletPasses.addIOS([file.uri]));
    }
  };

  return (
    <Screen>
      <Card>
        <Row
          label="Takes passes"
          value={canAdd === undefined ? "" : canAdd ? "Yes" : "No"}
        />
        <Label kind="muted">
          A server makes and signs a pass, so this example has none of its own.
          Try one that you have.
        </Label>
      </Card>
      {platform === "ios" ? (
        <Card>
          <Label kind="title">A .pkpass file</Label>
          <Label kind="muted">
            From an airline&apos;s mail, for example, kept in Files.
          </Label>
          <AddPassButton
            outlined
            style={styles.button}
            onPressed={() => void addFile()}
          />
        </Card>
      ) : (
        <Card>
          <Label kind="title">A signed token</Label>
          <TextInput
            value={token}
            onChangeText={setToken}
            placeholder="eyJhbGciOi…"
            placeholderTextColor={colors.muted}
            autoCapitalize="none"
            autoCorrect={false}
            multiline
            style={[
              styles.input,
              { color: colors.text, borderColor: colors.border },
            ]}
          />
          <Button
            icon="ticket"
            title="Show the pass"
            disabled={token === "" || canAdd !== true}
            onPress={() =>
              add(async () =>
                platform === "android" ? WalletPasses.addAndroid(token) : false,
              )
            }
          />
        </Card>
      )}
      {message !== null && <Label kind="muted">{message}</Label>}
    </Screen>
  );
}

const styles = StyleSheet.create({
  button: { width: 200, height: 52 },
  input: { minHeight: 80, borderWidth: 1, borderRadius: 12, padding: 12 },
});
