import { useCallback, useEffect, useState } from "react";

import { Updates, UpdatesError, type Update } from "@crosstive/updates";

import {
  Button,
  Card,
  Label,
  Progress,
  Row,
  Screen,
  bytes,
  useColors,
} from "../ui";

const SOURCES = {
  "built-in": "The app in the store",
  update: "An update",
  development: "Metro, for development",
};

const day = (update: Update) =>
  new Date(update.createdMs).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });

/** Shows which JavaScript runs, and gets a newer one. */
export function LiveUpdate() {
  const colors = useColors();
  const [running] = useState(() => Updates.running());
  const update = running?.update;
  const [found, setFound] = useState<Update>();
  const [progress, setProgress] = useState<number>();
  const [message, setMessage] = useState<string>();

  useEffect(() => {
    const listeners = [
      Updates.onProgress(({ receivedBytes, totalBytes }) =>
        setProgress(receivedBytes / totalBytes),
      ),
      // One that the app got by itself, too.
      Updates.onDownloaded(setFound),
    ];
    return () => listeners.forEach((listener) => listener.remove());
  }, []);

  const attempt = useCallback(async (step: () => Promise<Update | null>) => {
    setMessage(undefined);
    try {
      const update = await step();
      setFound(update ?? undefined);
      if (!update) setMessage("This is the newest version.");
    } catch (error) {
      if (!(error instanceof UpdatesError)) throw error;
      setMessage(error.message);
    } finally {
      setProgress(undefined);
    }
  }, []);

  return (
    <Screen>
      <Card>
        <Label kind="title">What runs now</Label>
        <Row
          label="From"
          value={running ? SOURCES[running.source] : "Unknown"}
        />
        {update && <Row label="Made" value={day(update)} />}
        {update?.message && <Row label="Changes" value={update.message} />}
        <Row label="Channel" value={running?.channel ?? "None"} />
        <Row label="Native code" value={running?.runtime ?? "Unknown"} />
      </Card>
      {found ? (
        <Card>
          <Label kind="title">{found.message ?? "A new version"}</Label>
          <Label kind="muted">
            {day(found)} · {bytes(found.sizeBytes)}
          </Label>
          {progress !== undefined && (
            <Progress value={progress} color={colors.teal} />
          )}
          {found.isDownloaded ? (
            <Button
              icon="refresh"
              title="Restart to update"
              onPress={() => Updates.reload()}
            />
          ) : (
            <Button
              icon="download"
              title="Download"
              disabled={progress !== undefined}
              onPress={() => attempt(Updates.download)}
            />
          )}
        </Card>
      ) : (
        <Button
          icon="refresh"
          title="Look for an update"
          onPress={() => attempt(Updates.check)}
        />
      )}
      {message && <Label kind="muted">{message}</Label>}
    </Screen>
  );
}
