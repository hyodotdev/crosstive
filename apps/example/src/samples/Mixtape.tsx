import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import {
  Audio,
  type PlaybackStatus,
  type Repeat,
  type Track,
} from "@crosstive/audio";
import { Image } from "@crosstive/image";

import { mediaUri, pictureUri } from "../assetUri";
import {
  Card,
  clock,
  Empty,
  IconButton,
  Label,
  Progress,
  Screen,
  Segmented,
  useColors,
} from "../ui";

const tracks = (): Track[] => [
  {
    uri: mediaUri(require("../../assets/low-tide.m4a")),
    title: "Low Tide",
    artist: "Crosstive",
    album: "Mixtape",
    artworkUri: pictureUri(require("../../assets/pictures/lake.jpg")),
  },
  {
    uri: mediaUri(require("../../assets/lighthouse.m4a")),
    title: "Lighthouse",
    artist: "Crosstive",
    album: "Mixtape",
    artworkUri: pictureUri(require("../../assets/pictures/harbor.jpg")),
  },
  {
    uri: mediaUri(require("../../assets/paper-boats.m4a")),
    title: "Paper Boats",
    artist: "Crosstive",
    album: "Mixtape",
    artworkUri: pictureUri(require("../../assets/pictures/dawn.jpg")),
  },
];

const REPEATS: Record<Repeat, string> = {
  off: "Play once",
  all: "Repeat all",
  track: "Repeat one",
};

/** Three tracks that play on with the screen off, with controls on the lock screen. */
export function Mixtape() {
  const colors = useColors();
  const [tape] = useState(tracks);
  const [status, setStatus] = useState<PlaybackStatus>();
  const [repeats, setRepeats] = useState<Repeat>("off");
  const [rate, setRate] = useState(1);
  const [message, setMessage] = useState<string>();

  useEffect(() => {
    let sound: number | undefined;
    let isOpen = true;
    const changed = Audio.onPlaybackChanged(setStatus);
    const failed = Audio.onPlaybackFailed(({ message }) => setMessage(message));
    Audio.loadTracks(tape)
      .then(({ id }) => {
        sound = id;
        if (!isOpen) return Audio.unload(id);
        Audio.showControls(id);
        setStatus(Audio.status(id));
      })
      .catch((error: Error) => setMessage(error.message));
    return () => {
      isOpen = false;
      changed.remove();
      failed.remove();
      if (sound !== undefined) Audio.unload(sound);
    };
  }, [tape]);

  if (message !== undefined)
    return (
      <Empty icon="speaker" color={colors.red} title="No music">
        {message}
      </Empty>
    );
  if (status === undefined) return null;

  const { sound, track, positionMs, durationMs, playing } = status;
  const last = tape.length - 1;
  const skip = (to: number) => Audio.skipTo(sound, to);

  return (
    <Screen>
      <Card style={styles.player}>
        <Image
          source={tape[track].artworkUri ?? ""}
          contentFit="cover"
          style={styles.artwork}
        />
        <View style={styles.title}>
          <Label kind="title">{tape[track].title}</Label>
          <Label kind="muted">{tape[track].artist}</Label>
        </View>
        <Progress
          value={durationMs ? positionMs / durationMs : 0}
          color={colors.accent}
        />
        <View style={styles.row}>
          <Label kind="muted" style={styles.digits}>
            {clock(positionMs)}
          </Label>
          <Label kind="muted" style={styles.digits}>
            {clock(durationMs ?? 0)}
          </Label>
        </View>
        <View style={styles.buttons}>
          <IconButton
            icon="rewind"
            label="Previous"
            color={colors.accent}
            onPress={() => skip(track > 0 ? track - 1 : last)}
          />
          <IconButton
            icon={playing ? "pause" : "play"}
            label={playing ? "Pause" : "Play"}
            color={colors.accent}
            onPress={() => (playing ? Audio.pause(sound) : Audio.play(sound))}
          />
          <IconButton
            icon="forward"
            label="Next"
            color={colors.accent}
            onPress={() => skip(track < last ? track + 1 : 0)}
          />
        </View>
      </Card>
      <Segmented
        options={["off", "all", "track"] as const}
        labelOf={(option) => REPEATS[option]}
        value={repeats}
        onChange={(repeats) => {
          setRepeats(repeats);
          Audio.adjust(sound, { repeats });
        }}
      />
      <Segmented
        options={[0.75, 1, 1.5]}
        labelOf={(option) => `${option}×`}
        value={rate}
        onChange={(rate) => {
          setRate(rate);
          Audio.adjust(sound, { rate });
        }}
      />
      <Card>
        {tape.map(({ title }, index) => (
          <Pressable
            key={title}
            accessibilityRole="button"
            accessibilityState={{ selected: index === track }}
            onPress={() => {
              skip(index);
              Audio.play(sound);
            }}
          >
            <Label
              kind={index === track ? "title" : "muted"}
              style={styles.track}
            >
              {index + 1}. {title}
            </Label>
          </Pressable>
        ))}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  player: { gap: 14 },
  artwork: { width: "100%", aspectRatio: 1.5, borderRadius: 14 },
  title: { gap: 2 },
  row: { flexDirection: "row", justifyContent: "space-between" },
  digits: { fontVariant: ["tabular-nums"] },
  buttons: { flexDirection: "row", justifyContent: "center", gap: 28 },
  track: { paddingVertical: 8 },
});
