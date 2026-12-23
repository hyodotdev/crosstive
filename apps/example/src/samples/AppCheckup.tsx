import { useCallback, useEffect, useState } from "react";
import { Platform } from "react-native";

import {
  Diagnostics,
  type DiagnosticKind,
  type DiagnosticReport,
  type MemoryUse,
} from "@crosstive/diagnostics";

import {
  Button,
  Card,
  Empty,
  Label,
  Row,
  Screen,
  bytes,
  useColors,
} from "../ui";

const KINDS: Record<DiagnosticKind, string> = {
  crash: "Crashed",
  hang: "Froze",
  memory: "Ran out of memory",
  "slow-start": "Started too slowly",
  resources: "Used too much power",
  "disk-writes": "Wrote too much",
};

const HAS_REPORTS = Platform.OS === "ios" || Platform.OS === "android";

const seconds = (ms: number | null) =>
  ms === null ? "Not measured" : `${(ms / 1000).toFixed(2)} s`;

/** Shows how this start went, and what ended earlier ones. */
export function AppCheckup() {
  const colors = useColors();
  const [start] = useState(() => {
    Diagnostics.markReady();
    return Diagnostics.startup();
  });
  const [memory, setMemory] = useState<MemoryUse>();
  const [reports, setReports] = useState<DiagnosticReport[]>([]);

  const refresh = useCallback(async () => {
    if (Platform.OS !== "web") setMemory(await Diagnostics.memory());
    if (HAS_REPORTS) setReports(await Diagnostics.reports());
  }, []);

  useEffect(() => void refresh(), [refresh]);

  const clear = async () => {
    await Diagnostics.remove(reports.map(({ id }) => id));
    await refresh();
  };

  return (
    <Screen>
      <Card>
        <Label kind="title">This start</Label>
        <Row label="First screen" value={seconds(start.firstScreenMs)} />
        <Row label="Ready to use" value={seconds(start.readyMs)} />
        {memory && <Row label="Memory" value={bytes(memory.usedBytes)} />}
        {memory?.availableBytes != null && (
          <Row label="Memory left" value={bytes(memory.availableBytes)} />
        )}
      </Card>
      {reports.map(({ id, kind, atMs, message, stack }) => (
        <Card key={id}>
          <Label kind="title">{KINDS[kind]}</Label>
          <Label kind="muted">{new Date(atMs).toLocaleString()}</Label>
          {message && <Label>{message}</Label>}
          {stack && <Label kind="muted">{stack.slice(0, 400)}</Label>}
        </Card>
      ))}
      {HAS_REPORTS && reports.length === 0 && (
        <Empty icon="shield" color={colors.teal} title="Nothing went wrong">
          What ends the app shows up here after the next start.
        </Empty>
      )}
      {reports.length > 0 && (
        <Button icon="trash" title="Remove the reports" quiet onPress={clear} />
      )}
      {HAS_REPORTS && (
        <Button
          icon="flame"
          title="Crash the app"
          quiet
          onPress={() =>
            // An error in a handler would only be logged.
            setTimeout(() => {
              throw new Error("A crash to try the reports");
            })
          }
        />
      )}
    </Screen>
  );
}
