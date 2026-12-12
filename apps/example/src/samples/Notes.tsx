import { useState } from "react";
import { FlatList, StyleSheet, View } from "react-native";

import { Kv } from "@crosstive/kv";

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

/** Each note is one Kv entry under this prefix, keyed by when it was written. */
const PREFIX = "note:";

function readNotes(): { key: string; text: string }[] {
  return Kv.keys()
    .filter((key) => key.startsWith(PREFIX))
    .sort()
    .reverse()
    .map((key) => ({ key, text: Kv.get(key) ?? "" }));
}

/** Notes kept in Kv, which writes them to a file that survives restarts. */
export function Notes() {
  const colors = useColors();
  const [notes, setNotes] = useState(readNotes);
  const [draft, setDraft] = useState("");
  const [compacted, setCompacted] = useState<string | null>(null);

  const add = () => {
    Kv.set(`${PREFIX}${Date.now()}`, draft.trim());
    setDraft("");
    setNotes(readNotes());
  };

  const remove = (key: string) => {
    Kv.remove(key);
    setNotes(readNotes());
  };

  const compact = async () => {
    const report = await Kv.compact();
    setCompacted(
      `Freed ${report.freedBytes} bytes; ${report.liveKeys} keys remain.`,
    );
  };

  return (
    <FlatList
      contentContainerStyle={content}
      data={notes}
      keyExtractor={(note) => note.key}
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={
        <Card>
          <Field
            value={draft}
            onChangeText={setDraft}
            placeholder="Write a note"
            multiline
            style={styles.input}
          />
          <Button title="Save" onPress={add} disabled={draft.trim() === ""} />
        </Card>
      }
      ListEmptyComponent={
        <Empty icon="note" color={colors.amber} title="No notes yet">
          Save one, then close the app or reload the page. It is still here.
        </Empty>
      }
      ListFooterComponent={
        <View style={styles.footer}>
          <Button quiet title="Compact storage" onPress={compact} />
          {compacted !== null && (
            <Label kind="muted" style={styles.report}>
              {compacted}
            </Label>
          )}
        </View>
      }
      renderItem={({ item }) => (
        <Card style={styles.note}>
          <View style={styles.text}>
            <Label>{item.text}</Label>
            <Label kind="muted">
              {new Date(Number(item.key.slice(PREFIX.length))).toLocaleString()}
            </Label>
          </View>
          <IconButton
            icon="trash"
            label="Delete"
            color={colors.red}
            onPress={() => remove(item.key)}
          />
        </Card>
      )}
    />
  );
}

const styles = StyleSheet.create({
  input: { minHeight: 88, textAlignVertical: "top" },
  note: { flexDirection: "row", alignItems: "center" },
  text: { flex: 1, gap: 4 },
  footer: { gap: 10 },
  report: { textAlign: "center" },
});
