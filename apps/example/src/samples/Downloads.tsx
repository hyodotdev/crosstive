import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

import { FileSystem } from "@crosstive/file-system";
import { Transfer, TransferError } from "@crosstive/transfer";

import {
  Button,
  bytes,
  Card,
  IconButton,
  Label,
  Progress,
  Screen,
  useColors,
} from "../ui";

const SITE = "https://crosstive.hyo.dev/";
const FILES = [
  { name: "llms-full.txt", title: "The documentation as one text" },
  { name: "platforms.webp", title: "A picture from the site" },
];

type State =
  | { kind: "none"; message?: string; canGoOn?: boolean }
  | { kind: "running"; done: number; total: number | null }
  | { kind: "saved"; size: number };

/** One file: download it, watch it arrive, stop it, delete it. */
function File({ name, title }: { name: string; title: string }) {
  const colors = useColors();
  const [state, setState] = useState<State>({ kind: "none" });
  const to = `${FileSystem.documentDirectory()}${name}`;

  useEffect(() => {
    // The file of an earlier run is still there.
    FileSystem.info(to).then(
      (info) => info && setState({ kind: "saved", size: info.size }),
    );
    const progress = Transfer.onProgressed(({ id, bytes: done, total }) => {
      if (id === name) {
        setState({ kind: "running", done, total });
      }
    });
    return () => {
      progress.remove();
      Transfer.cancel(name);
    };
  }, [name, to]);

  const start = async () => {
    setState({ kind: "running", done: 0, total: null });
    try {
      const options = { resume: true };
      const { size } = await Transfer.download(name, SITE + name, to, options);
      setState({ kind: "saved", size });
    } catch (error) {
      if (!(error instanceof TransferError)) {
        throw error;
      }
      setState({
        kind: "none",
        canGoOn: true,
        message:
          {
            cancelled: "Stopped",
            network: "There is no connection.",
            "timed-out": "The server went quiet.",
          }[error.code as string] ?? error.message,
      });
    }
  };

  const remove = async () => {
    await FileSystem.remove(to);
    setState({ kind: "none" });
  };

  return (
    <Card>
      <View style={styles.line}>
        <View style={styles.name}>
          <Label kind="title">{title}</Label>
          <Label kind="muted">
            {state.kind === "saved"
              ? `${bytes(state.size)} on this device`
              : state.kind === "running"
                ? bytes(state.done)
                : (state.message ?? name)}
          </Label>
        </View>
        {state.kind === "saved" && (
          <IconButton
            icon="trash"
            label={`Delete ${name}`}
            color={colors.red}
            onPress={remove}
          />
        )}
        {state.kind === "running" && (
          <IconButton
            icon="stop"
            label={`Stop ${name}`}
            color={colors.red}
            onPress={() => Transfer.cancel(name)}
          />
        )}
      </View>
      {state.kind === "running" && (
        <Progress
          // A server may not tell how large a file is.
          value={state.total === null ? 0 : state.done / state.total}
          color={colors.blue}
        />
      )}
      {state.kind === "none" && (
        <Button
          quiet
          icon="download"
          title={state.canGoOn ? "Go on" : "Download"}
          onPress={start}
        />
      )}
    </Card>
  );
}

/** Files from the web, kept on the device. */
export function Downloads() {
  return (
    <Screen>
      {FILES.map((file) => (
        <File key={file.name} {...file} />
      ))}
      <Label kind="muted">
        Close the sample and come back: what you downloaded is still here. A
        download you stopped goes on where it was, except in a browser.
      </Label>
    </Screen>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center", gap: 12 },
  name: { flex: 1, gap: 2 },
});
