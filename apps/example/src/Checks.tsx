import { useEffect, useState } from "react";
import { FileSystem } from "@crosstive/file-system";
import { FlatList, StyleSheet } from "react-native";

import { runBench } from "./bench";
import { runConformance } from "./conformance";
import { runFixtures, runPanicFixtures } from "./fixtures";
import { platform } from "./platform";
import { Button, Card, type Colors, content, Label, useColors } from "./ui";
import { runViewFixtures, ViewStage } from "./viewFixtures";

/** Marks the lines `scripts/run-*.sh` reads from the device log. */
const TAG = "CrosstiveExample";

/** Android drops lines that an app logs faster than the log takes them. */
const LINES_AT_ONCE = 20;
const LOG_PAUSE_MS = 50;

/**
 * Runs every check: the generator fixtures and their view, each module's conformance suite,
 * the benchmark, and last the fixtures that stop a module. `provides` names
 * the conformance needs the caller arranged.
 */
async function runChecks(provides: string[], emit: (line: string) => void) {
  emit(`START platform=${platform} build=${__DEV__ ? "debug" : "release"}`);
  const fixtures = await runFixtures();
  const emitSlowly = async (lines: string[]) => {
    for (const [index, line] of lines.entries()) {
      if (index % LINES_AT_ONCE === LINES_AT_ONCE - 1) {
        await new Promise<void>((resolve) => setTimeout(resolve, LOG_PAUSE_MS));
      }
      emit(line);
    }
  };
  const report = (results: typeof fixtures) =>
    emitSlowly(
      results.map((result) => {
        const status = result.blocked ? "BLOCKED" : result.ok ? "PASS" : "FAIL";
        return `${status} ${result.name}: ${result.detail}`;
      }),
    );
  await report(fixtures);
  const views = await runViewFixtures(provides);
  await report(views);
  fixtures.push(...views);
  // A script acts on this line when a case needs something during its run.
  const conformance = await runConformance(provides, (module, name) =>
    emit(`RUN conformance / ${module} / ${name}`),
  );
  await emitSlowly(
    conformance.map((result) => {
      const name = `conformance / ${result.module} / ${result.case}`;
      return `${result.status.toUpperCase()} ${name}${result.detail && `: ${result.detail}`}`;
    }),
  );
  await runBench(({ name, nsPerCall }) =>
    emit(`BENCH ${nsPerCall} ns/call ${name}`),
  );
  const panics = await runPanicFixtures();
  await report(panics);
  fixtures.push(...panics);

  const count = (status: string) =>
    conformance.filter((result) => result.status === status).length;
  const passed = fixtures.filter((result) => result.ok).length + count("pass");
  const total = fixtures.length + conformance.length;
  const blocked =
    fixtures.filter((result) => result.blocked).length + count("blocked");
  emit(`DONE passed=${passed}/${total} blocked=${blocked}`);
}

/** Where the report of the last run is kept, for a device with no readable log. */
const REPORT = FileSystem.documentDirectory() + "checks.txt";

const LINE_COLORS: Record<string, keyof Colors> = {
  PASS: "green",
  FAIL: "red",
  BLOCKED: "amber",
  CRASH: "red",
};

/**
 * Every check of every module, for maintenance. A script that launched the
 * app passes what it arranged in `autorun`, and the checks start at once.
 */
export function Checks({ autorun }: { autorun: string[] | null }) {
  const colors = useColors();
  const [lines, setLines] = useState<string[]>([]);
  const [running, setRunning] = useState(false);

  const run = (provides: string[]) => {
    setLines([]);
    setRunning(true);
    const report: string[] = [];
    const emit = (line: string) => {
      console.log(`${TAG} ${line}`);
      report.push(`${TAG} ${line}`);
      setLines((current) => [...current, line]);
    };
    runChecks(provides, emit)
      .catch((error: unknown) => emit(`CRASH ${String(error)}`))
      // A phone has no log a script can read, so the report is also a file.
      .then(() => FileSystem.writeText(REPORT, report.join("\n") + "\n"))
      .finally(() => setRunning(false));
  };

  useEffect(() => {
    if (autorun !== null) {
      run(autorun);
    }
  }, [autorun]);

  const done = lines.find((line) => line.startsWith("DONE"));
  const failed = lines.filter((line) => line.startsWith("FAIL")).length;

  return (
    <FlatList
      contentContainerStyle={[content, styles.lines]}
      data={lines}
      keyExtractor={(_, index) => String(index)}
      ListHeaderComponent={
        <Card>
          <Label kind="title">
            {running
              ? "Running…"
              : done !== undefined
                ? `${done.slice(5)}${failed > 0 ? ` · ${failed} failed` : ""}`
                : "Generator fixtures, conformance suites, and benchmarks"}
          </Label>
          <Label kind="muted">
            The checks clear Kv, so the notes and memo list start empty
            afterwards. Cases that need the microphone, photos, or a biometric
            run only when a check script arranges them; here they are blocked.
          </Label>
          <ViewStage />
          <Button
            title="Run every check"
            onPress={() => run([])}
            // On the web a panic stops the fixture module until the page reloads.
            disabled={running || (platform === "web" && done !== undefined)}
          />
        </Card>
      }
      renderItem={({ item }) => (
        <Label
          kind="mono"
          color={colors[LINE_COLORS[item.split(" ")[0]] ?? "text"]}
          style={styles.line}
        >
          {item}
        </Label>
      )}
    />
  );
}

const styles = StyleSheet.create({
  lines: { gap: 4 },
  line: { fontSize: 11, lineHeight: 16 },
});
