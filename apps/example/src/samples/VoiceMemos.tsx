import { useEffect, useState } from "react";
import { FlatList, Pressable, StyleSheet, View } from "react-native";

import {
  Audio,
  AudioError,
  type PlaybackStatus,
  type RecordingProgress,
} from "@crosstive/audio";
import { Kv } from "@crosstive/kv";

import {
  Button,
  Card,
  clock,
  content,
  Empty,
  Icon,
  IconButton,
  Label,
  Progress,
  soft,
  useColors,
} from "../ui";

/** A recording the list keeps. */
interface Memo {
  uri: string;
  durationMs: number;
  created: number;
}

/** Kv keeps the list between launches; Audio owns the files. */
const KEY = "recordings";

function readMemos(): Memo[] {
  return JSON.parse(Kv.get(KEY) ?? "[]") as Memo[];
}

function useMemos() {
  const [memos, setMemos] = useState(readMemos);
  const save = (next: Memo[]) => {
    Kv.set(KEY, JSON.stringify(next));
    setMemos(next);
  };
  return [memos, save] as const;
}

/** How many of the last loudness readings the meter draws. */
const BARS = 36;

/** The loudness of the last moments, newest on the right. */
function Meter({ levels }: { levels: number[] }) {
  const colors = useColors();
  return (
    <View style={styles.meter}>
      {Array.from({ length: BARS }, (_, index) => {
        const level = levels[levels.length - BARS + index];
        return (
          <View
            key={index}
            style={[
              styles.bar,
              {
                height: 4 + (level ?? 0) * 60,
                backgroundColor:
                  level === undefined ? colors.border : colors.red,
              },
            ]}
          />
        );
      })}
    </View>
  );
}

/** The sound that is loaded, and what the player last reported. */
interface Loaded {
  uri: string;
  status: PlaybackStatus;
}

/** Records memos, lists them, and plays one at a time. */
export function VoiceMemos() {
  const colors = useColors();
  const [memos, saveMemos] = useMemos();
  const [recording, setRecording] = useState(false);
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState<RecordingProgress[]>([]);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  /** Runs a recording step and shows why it failed. */
  const attempt = async (step: () => Promise<void>) => {
    try {
      await step();
    } catch (error) {
      if (!(error instanceof AudioError)) {
        throw error;
      }
      setMessage(`Recording failed: ${error.code}`);
    }
  };

  const stop = async () => {
    setRecording(false);
    setPaused(false);
    const finished = await Audio.stopRecording();
    saveMemos([{ ...finished, created: Date.now() }, ...readMemos()]);
  };

  useEffect(() => {
    const progressed = Audio.onRecordingProgressed((next) =>
      setProgress((all) => [...all.slice(-BARS), next]),
    );
    const interrupted = Audio.onRecordingInterrupted(() => {
      setMessage("Something else took the microphone. The memo ends there.");
      attempt(stop);
    });
    return () => {
      progressed.remove();
      interrupted.remove();
      // Leaving the screen discards a recording in progress.
      Audio.stopRecording().catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    const changed = Audio.onPlaybackChanged((status) =>
      setLoaded((current) =>
        current?.status.sound === status.sound
          ? { ...current, status }
          : current,
      ),
    );
    const failed = Audio.onPlaybackFailed((failure) =>
      setMessage(`Playback failed: ${failure.message}`),
    );
    return () => {
      changed.remove();
      failed.remove();
    };
  }, []);

  // Each sound is released when another replaces it or the screen closes.
  const sound = loaded?.status.sound;
  useEffect(
    () => (sound === undefined ? undefined : () => Audio.unload(sound)),
    [sound],
  );

  const start = async () => {
    if ((await Audio.requestPermission()) === "denied") {
      setMessage("Allow the microphone in Settings to record.");
      return;
    }
    setProgress([]);
    await Audio.startRecording();
    setRecording(true);
  };

  const record = () => {
    setMessage(null);
    return attempt(recording ? stop : start);
  };

  const pause = () =>
    attempt(async () => {
      await (paused ? Audio.resumeRecording() : Audio.pauseRecording());
      setPaused(!paused);
    });

  const toggle = async (memo: Memo) => {
    setMessage(null);
    if (loaded?.uri === memo.uri) {
      if (loaded.status.playing) {
        Audio.pause(loaded.status.sound);
      } else {
        Audio.play(loaded.status.sound);
      }
      return;
    }
    try {
      const { id } = await Audio.load(memo.uri);
      setLoaded({ uri: memo.uri, status: Audio.status(id) });
      Audio.play(id);
    } catch (error) {
      if (!(error instanceof AudioError) || error.code !== "unreadable") {
        throw error;
      }
      // The system cleared the cache, or the page that recorded it closed.
      saveMemos(memos.filter((other) => other.uri !== memo.uri));
      setMessage("That recording is gone, so it was removed from the list.");
    }
  };

  const remove = (memo: Memo) => {
    if (loaded?.uri === memo.uri) {
      setLoaded(null);
    }
    saveMemos(memos.filter((other) => other.uri !== memo.uri));
  };

  return (
    <FlatList
      contentContainerStyle={content}
      data={memos}
      keyExtractor={(memo) => memo.uri}
      ListHeaderComponent={
        <Card style={styles.recorder}>
          <Label kind="display" style={styles.time}>
            {clock(recording ? (progress.at(-1)?.durationMs ?? 0) : 0)}
          </Label>
          <Meter levels={recording ? progress.map(({ level }) => level) : []} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={recording ? "Stop" : "Record"}
            onPress={record}
            style={({ pressed }) => [
              styles.record,
              {
                backgroundColor: recording ? soft(colors.red) : colors.red,
                borderColor: soft(colors.red),
                opacity: pressed ? 0.7 : 1,
              },
            ]}
          >
            <Icon
              name={recording ? "stop" : "microphone"}
              color={recording ? colors.red : colors.card}
              size={30}
            />
          </Pressable>
          {recording && (
            <Button
              quiet
              icon={paused ? "microphone" : "pause"}
              title={paused ? "Go on" : "Pause"}
              onPress={pause}
            />
          )}
          <Label kind="muted" style={styles.message}>
            {message ?? (recording ? "Tap to stop" : "Tap to record")}
          </Label>
        </Card>
      }
      ListEmptyComponent={
        <Empty icon="microphone" color={colors.red} title="No memos yet">
          A memo you record appears here, ready to play.
        </Empty>
      }
      renderItem={({ item }) => {
        const status = loaded?.uri === item.uri ? loaded.status : null;
        const position = status?.positionMs ?? 0;
        const playing = status?.playing ?? false;
        return (
          <Card style={styles.memo}>
            <IconButton
              icon={playing ? "pause" : "play"}
              label={playing ? "Pause" : "Play"}
              color={colors.accent}
              onPress={() => toggle(item)}
            />
            <View style={styles.details}>
              <Label kind="title">
                {new Date(item.created).toLocaleString()}
              </Label>
              <Progress
                value={item.durationMs > 0 ? position / item.durationMs : 0}
                color={colors.accent}
              />
              <Label kind="muted" style={styles.digits}>
                {clock(position)} / {clock(item.durationMs)}
              </Label>
            </View>
            <IconButton
              icon="trash"
              label="Delete"
              color={colors.red}
              onPress={() => remove(item)}
            />
          </Card>
        );
      }}
    />
  );
}

const styles = StyleSheet.create({
  recorder: { alignItems: "center", gap: 16, paddingVertical: 24 },
  time: { fontSize: 52, fontWeight: "300", fontVariant: ["tabular-nums"] },
  meter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    height: 64,
  },
  bar: { width: 4, borderRadius: 2 },
  record: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 4,
    alignItems: "center",
    justifyContent: "center",
  },
  message: { textAlign: "center" },
  memo: { flexDirection: "row", alignItems: "center", gap: 14, padding: 14 },
  details: { flex: 1, gap: 6 },
  digits: { fontVariant: ["tabular-nums"] },
});
