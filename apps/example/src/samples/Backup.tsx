import { useEffect, useState } from "react";

import { FileSystem } from "@crosstive/file-system";
import { Sharing } from "@crosstive/sharing";
import { Zip, type ZipEntry, ZipError } from "@crosstive/zip";

import { platform } from "../platform";
import {
  Button,
  bytes,
  Card,
  Empty,
  Field,
  Label,
  Progress,
  Row,
  Screen,
  useColors,
} from "../ui";

const JOURNAL = `${FileSystem.documentDirectory()}journal/`;
const RESTORED = `${FileSystem.cacheDirectory()}restored/`;
const BACKUP = `${FileSystem.cacheDirectory()}journal.zip`;

const PAGES = {
  "monday.txt": "Walked to the harbor before the shops opened. ".repeat(40),
  "tuesday.txt": "Rain all day, so soup and a long book. ".repeat(40),
  "trip/list.txt": "Boots, map, tea, the good camera. ".repeat(40),
};

/** The journal the sample backs up. */
async function writeJournal() {
  await FileSystem.makeDirectory(`${JOURNAL}trip`);
  for (const [name, text] of Object.entries(PAGES)) {
    await FileSystem.writeText(JOURNAL + name, text);
  }
}

/** Packs a journal into one locked file and opens it again. */
export function Backup() {
  const colors = useColors();
  const [password, setPassword] = useState("");
  const [entries, setEntries] = useState<ZipEntry[] | null>(null);
  const [done, setDone] = useState(0);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => {
    const subscription = Zip.onProgressed(({ bytes, total }) =>
      setDone(bytes / total),
    );
    return () => subscription.remove();
  }, []);

  /** Runs one action and says what became of it. */
  const attempt = async (action: () => Promise<string>) => {
    setDone(0);
    try {
      setNote(await action());
    } catch (error) {
      if (!(error instanceof ZipError)) {
        throw error;
      }
      setNote(
        error.code === "wrong-password"
          ? "That is not the password of this backup."
          : error.message,
      );
    }
  };

  const backUp = () =>
    attempt(async () => {
      await writeJournal();
      await Zip.pack([JOURNAL], BACKUP, { password: password || null });
      setEntries(await Zip.list(BACKUP));
      return password === "" ? "Packed." : "Packed and locked.";
    });

  const restore = () =>
    attempt(async () => {
      await FileSystem.remove(RESTORED);
      await Zip.unpack(BACKUP, RESTORED, { password: password || null });
      const page = await FileSystem.readText(`${RESTORED}monday.txt`);
      return `Restored. Monday: “${page.slice(0, 45)}…”`;
    });

  const files = entries?.filter((entry) => !entry.isDirectory) ?? [];
  const sum = (of: (entry: ZipEntry) => number) =>
    bytes(files.reduce((total, entry) => total + of(entry), 0));
  return (
    <Screen>
      <Field
        placeholder="Password, if you like"
        autoCapitalize="none"
        secureTextEntry
        value={password}
        onChangeText={setPassword}
      />
      {entries === null ? (
        <Empty icon="folder" color={colors.amber} title="Back up a journal">
          Three pages become one ZIP file. With a password, nobody else can read
          them.
        </Empty>
      ) : (
        <Card>
          {files.map((entry) => (
            <Row
              key={entry.name}
              label={entry.name}
              value={bytes(entry.size)}
            />
          ))}
          <Row
            label="In the ZIP file"
            value={`${sum((entry) => entry.compressedSize)} of ${sum((entry) => entry.size)}`}
          />
          <Progress value={done} color={colors.amber} />
        </Card>
      )}
      <Button
        icon="lock"
        title={entries === null ? "Back up" : "Back up again"}
        onPress={backUp}
      />
      {entries !== null && (
        <Button quiet icon="download" title="Restore" onPress={restore} />
      )}
      {entries !== null && platform !== "web" && platform !== "tvos" && (
        <Button
          quiet
          icon="upload"
          title="Share the ZIP file"
          onPress={() => Sharing.share({ files: [BACKUP] })}
        />
      )}
      {note !== null && <Label kind="muted">{note}</Label>}
    </Screen>
  );
}
