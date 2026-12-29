import { useEffect, useState } from "react";
import { FlatList, Keyboard, Pressable, StyleSheet, View } from "react-native";

import {
  DocumentPicker,
  DocumentPickerError,
  type PickedDocument,
} from "@crosstive/document-picker";
import { FileSystem, FileSystemError } from "@crosstive/file-system";
import { Sharing, SharingError } from "@crosstive/sharing";

import { platform } from "../platform";
import {
  Button,
  bytes,
  Card,
  content,
  Empty,
  Field,
  Icon,
  IconButton,
  Label,
  useColors,
} from "../ui";

/** The folder of the sample, among the files the app keeps. */
const FOLDER = `${FileSystem.documentDirectory()}files/`;

/** A location is a URI, so a name with a space or an accent is encoded. */
const locationOf = (name: string) => FOLDER + encodeURIComponent(name);

interface Entry {
  name: string;
  size: number;
  modifiedAt: number | null;
}

/** What the folder holds, newest first. */
async function readFolder(): Promise<Entry[]> {
  await FileSystem.makeDirectory(FOLDER);
  const names = await FileSystem.list(FOLDER);
  const entries = await Promise.all(
    names.map(async (name) => {
      const info = await FileSystem.info(locationOf(name));
      return info && { name, size: info.size, modifiedAt: info.modifiedAt };
    }),
  );
  return entries
    .filter((entry) => entry !== null)
    .sort((a, b) => (b.modifiedAt ?? 0) - (a.modifiedAt ?? 0));
}

/** Puts a file the user chose into the folder. */
async function keep(file: PickedDocument): Promise<void> {
  if (platform === "web") {
    // A browser hands out a `blob:` URL, which is not a location.
    const chosen = await fetch(file.uri);
    await FileSystem.writeBytes(
      locationOf(file.name),
      await chosen.arrayBuffer(),
    );
  } else {
    await FileSystem.copy(file.uri, locationOf(file.name));
  }
}

/** The text of a file, or `null` for a picture, a PDF, and the like. */
async function readText(name: string): Promise<string | null> {
  try {
    return await FileSystem.readText(locationOf(name));
  } catch (error) {
    if (error instanceof FileSystemError && error.code === "not-text") {
      return null;
    }
    throw error;
  }
}

/** A folder of files: write one, add some, open, share, and delete them. */
export function Files() {
  const colors = useColors();
  const [files, setFiles] = useState<Entry[] | null>(null);
  /** Name of the open file; `null` while a new one is written. */
  const [open, setOpen] = useState<string | null>(null);
  const [name, setName] = useState("");
  /** `null` when the open file is not text. */
  const [text, setText] = useState<string | null>("");
  const [message, setMessage] = useState<string | null>(null);

  const refresh = async () => setFiles(await readFolder());

  /** Runs one action, then shows the folder as it is now. */
  const attempt = async (action: () => Promise<string | null>) => {
    try {
      setMessage(await action());
      await refresh();
    } catch (error) {
      if (
        !(error instanceof FileSystemError) &&
        !(error instanceof DocumentPickerError) &&
        !(error instanceof SharingError)
      ) {
        throw error;
      }
      setMessage(`That did not work: ${error.message}`);
    }
  };

  useEffect(() => {
    refresh();
  }, []);

  const close = () => {
    setOpen(null);
    setName("");
    setText("");
  };

  const show = (file: string) =>
    attempt(async () => {
      setText(await readText(file));
      setName(file);
      setOpen(file);
      return null;
    });

  const save = () =>
    attempt(async () => {
      const plain = name.trim().replaceAll("/", "-");
      const file = plain.includes(".") ? plain : `${plain}.txt`;
      await FileSystem.writeText(locationOf(file), text ?? "");
      close();
      Keyboard.dismiss();
      return `Saved ${file}`;
    });

  const add = () =>
    attempt(async () => {
      const chosen = await DocumentPicker.pick({ multiple: true });
      await Promise.all(chosen.map(keep));
      return chosen.length > 0 ? `Added ${chosen.length} to the folder` : null;
    });

  const share = (file: string) =>
    attempt(async () => {
      const { completed } = await Sharing.share(
        platform === "web"
          ? { title: file, text: text ?? "" }
          : { title: file, files: [locationOf(file)] },
      );
      return completed ? `Shared ${file}` : null;
    });

  const saveCopy = (file: string) =>
    attempt(async () => {
      const saved = await DocumentPicker.save(locationOf(file));
      return saved ? `Saved a copy of ${file}` : null;
    });

  const remove = (file: string) =>
    attempt(async () => {
      await FileSystem.remove(locationOf(file));
      if (file === open) {
        close();
      }
      return `Deleted ${file}`;
    });

  const total = files?.reduce((sum, file) => sum + file.size, 0) ?? 0;
  return (
    <FlatList
      contentContainerStyle={content}
      data={files ?? []}
      keyExtractor={(file) => file.name}
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={
        <View style={styles.header}>
          <Card>
            <Label kind="title">{open ?? "New text file"}</Label>
            {text === null ? (
              <Label kind="muted">
                This file is not text, so there is nothing to read here.
              </Label>
            ) : (
              <>
                {open === null && (
                  <Field
                    value={name}
                    onChangeText={setName}
                    placeholder="Name"
                    autoCapitalize="none"
                    autoCorrect={false}
                  />
                )}
                <Field
                  value={text}
                  onChangeText={setText}
                  placeholder="Text"
                  multiline
                  style={styles.text}
                />
                <Button
                  title="Save"
                  onPress={save}
                  disabled={name.trim() === ""}
                />
              </>
            )}
            {open !== null && (
              <View style={styles.actions}>
                {/* A browser reads no file of the app, so it shares the text. */}
                {(platform !== "web" || text !== null) && (
                  <Button
                    quiet
                    icon="upload"
                    title="Share"
                    onPress={() => share(open)}
                    style={styles.action}
                  />
                )}
                {platform !== "web" && (
                  <Button
                    quiet
                    icon="download"
                    title="Save to…"
                    onPress={() => saveCopy(open)}
                    style={styles.action}
                  />
                )}
                <Button
                  quiet
                  title="Close"
                  onPress={close}
                  style={styles.action}
                />
              </View>
            )}
          </Card>
          <Button
            quiet
            icon="plus"
            title="Add from this device"
            onPress={add}
          />
          {message !== null && (
            <Label kind="muted" style={styles.centered}>
              {message}
            </Label>
          )}
        </View>
      }
      ListEmptyComponent={
        files === null ? undefined : (
          <Empty icon="folder" color={colors.blue} title="The folder is empty">
            Files you save or add are here after a restart, too.
          </Empty>
        )
      }
      ListFooterComponent={
        total > 0 ? (
          <Label kind="muted" style={styles.centered}>
            {bytes(total)} in all
          </Label>
        ) : undefined
      }
      renderItem={({ item }) => (
        <Card style={styles.file}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Open ${item.name}`}
            onPress={() => show(item.name)}
            style={({ pressed }) => [styles.name, pressed && styles.pressed]}
          >
            <Icon name="note" color={colors.blue} />
            <View style={styles.details}>
              <Label kind="title" numberOfLines={1}>
                {item.name}
              </Label>
              <Label kind="muted">
                {bytes(item.size)}
                {item.modifiedAt !== null &&
                  ` · ${new Date(item.modifiedAt).toLocaleString()}`}
              </Label>
            </View>
          </Pressable>
          <IconButton
            icon="trash"
            label={`Delete ${item.name}`}
            color={colors.red}
            onPress={() => remove(item.name)}
          />
        </Card>
      )}
    />
  );
}

const styles = StyleSheet.create({
  header: { gap: 14 },
  text: { minHeight: 88, textAlignVertical: "top" },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  action: { flexGrow: 1 },
  centered: { textAlign: "center" },
  file: { flexDirection: "row", alignItems: "center", padding: 14 },
  name: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12 },
  pressed: { opacity: 0.6 },
  details: { flex: 1, gap: 2 },
});
