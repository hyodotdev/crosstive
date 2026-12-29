import { useEffect, useRef, useState } from "react";
import { Image, Pressable, StyleSheet, View } from "react-native";

import { ImagePicker, ImagePickerError } from "@crosstive/image-picker";
import { Video, type VideoHandle, type VideoState } from "@crosstive/video";
import {
  VideoThumbnails,
  VideoThumbnailsError,
} from "@crosstive/video-thumbnails";

import { mediaUri } from "../assetUri";
import { platform } from "../platform";
import {
  Button,
  Card,
  clock,
  focus,
  IconButton,
  Label,
  Progress,
  Screen,
  Segmented,
  Toggle,
  useColors,
} from "../ui";

const CLIP = mediaUri(require("../../assets/day.mp4"));
const RATES = [0.5, 1, 1.5, 2];
const FRAMES = 6;
const STEP = 3000;

/** Apple TV has neither a video picker nor Picture in Picture. */
const isTv = platform === "tvos";

interface Frame {
  uri: string;
  /** Milliseconds from the start. */
  time: number;
}

/** Frames taken at even steps through the video. */
function useFrames(source: string, duration: number) {
  const [frames, setFrames] = useState<Frame[]>([]);
  useEffect(() => {
    let current = true;
    const take = async () => {
      setFrames([]);
      for (let index = 0; index < FRAMES && current; index += 1) {
        const time = (duration * index) / FRAMES;
        const { uri } = await VideoThumbnails.generate(source, {
          positionMs: time,
          maxSize: 240,
        });
        if (current) {
          setFrames((taken) => [...taken, { uri, time }]);
        }
      }
    };
    if (duration > 0) {
      take().catch((error) => {
        // A video whose frames cannot be read plays without the strip.
        if (!(error instanceof VideoThumbnailsError)) {
          throw error;
        }
      });
    }
    return () => {
      current = false;
    };
  }, [source, duration]);
  return frames;
}

/** A video with the app's own controls, and a strip of its frames. */
export function Player() {
  const colors = useColors();
  const video = useRef<VideoHandle>(null);
  const [source, setSource] = useState(CLIP);
  const [paused, setPaused] = useState(true);
  const [state, setState] = useState<VideoState>("idle");
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [rate, setRate] = useState(1);
  const [controls, setControls] = useState(false);
  const [goesOn, setGoesOn] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const frames = useFrames(source, duration);

  const seek = (to: number) =>
    video.current?.seekTo(Math.min(duration, Math.max(0, to)));

  const pick = async () => {
    try {
      // Empty when the user closes the picker.
      const [picked] = await ImagePicker.pick({ media: "videos" });
      if (picked) {
        setMessage(null);
        setPosition(0);
        setDuration(0);
        setSource(picked.uri);
      }
    } catch (error) {
      if (!(error instanceof ImagePickerError)) {
        throw error;
      }
      setMessage(`No video picked: ${error.message}`);
    }
  };

  return (
    <Screen>
      <Card>
        <Video
          ref={video}
          source={source}
          paused={paused}
          rate={rate}
          controls={controls}
          pictureInPicture
          playsInBackground={goesOn}
          nowPlaying={goesOn ? { title: "Your video", skipMs: STEP } : null}
          onLoaded={(load) => setDuration(load.durationMs ?? 0)}
          onProgressed={(progress) => setPosition(progress.positionMs)}
          onSeeked={(sought) => setPosition(sought.positionMs)}
          onStateChanged={(change) => {
            setState(change.state);
            // The system's controls and headphones pause it too.
            if (change.state === "playing" || change.state === "paused") {
              setPaused(change.state === "paused");
            }
          }}
          onEnded={(end) => {
            setPosition(end.positionMs);
            setPaused(true);
          }}
          onPictureInPictureChanged={({ active }) =>
            setMessage(active ? "Playing in the small window" : null)
          }
          onFailed={(failure) => setMessage(`Cannot play: ${failure.message}`)}
          style={styles.video}
        />
        <Progress
          value={duration > 0 ? position / duration : 0}
          color={colors.accent}
        />
        <View style={styles.times}>
          <Label kind="muted" style={styles.digits}>
            {clock(position)}
          </Label>
          <Label kind="muted">{message ?? state}</Label>
          <Label kind="muted" style={styles.digits}>
            {clock(duration)}
          </Label>
        </View>
        <View style={styles.buttons}>
          {!isTv && (
            <IconButton
              icon="window"
              label="Picture in Picture"
              color={colors.accent}
              onPress={() => video.current?.enterPictureInPicture()}
            />
          )}
          <IconButton
            icon="rewind"
            label={`Back ${STEP / 1000} seconds`}
            color={colors.accent}
            onPress={() => seek(position - STEP)}
          />
          <IconButton
            icon={paused ? "play" : "pause"}
            label={paused ? "Play" : "Pause"}
            color={colors.accent}
            // After the end, playing starts over.
            onPress={() => setPaused(!paused)}
          />
          <IconButton
            icon="forward"
            label={`Forward ${STEP / 1000} seconds`}
            color={colors.accent}
            onPress={() => seek(position + STEP)}
          />
          <IconButton
            icon="expand"
            label="Full screen"
            color={colors.accent}
            onPress={() => video.current?.enterFullscreen()}
          />
        </View>
        {frames.length > 0 && (
          <View style={styles.strip}>
            {frames.map(({ uri, time }) => (
              <Pressable
                key={uri}
                accessibilityRole="imagebutton"
                accessibilityLabel={`Go to ${clock(time)}`}
                onPress={() => seek(time)}
                style={({ focused }) => [styles.frame, focus(focused, colors)]}
              >
                <Image source={{ uri }} style={styles.thumbnail} />
              </Pressable>
            ))}
          </View>
        )}
      </Card>
      <Card>
        <Label kind="title">Speed</Label>
        <Segmented
          options={RATES}
          value={rate}
          onChange={setRate}
          labelOf={(option) => `${option}×`}
        />
        <Toggle
          label="Show the system's controls"
          value={controls}
          onChange={setControls}
        />
        <Toggle
          label="Go on when the app is away"
          value={goesOn}
          onChange={setGoesOn}
        />
      </Card>
      {!isTv && (
        <Button quiet icon="film" title="Pick another video" onPress={pick} />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  video: { width: "100%", aspectRatio: 16 / 9, borderRadius: 12 },
  times: { flexDirection: "row", justifyContent: "space-between" },
  digits: { fontVariant: ["tabular-nums"] },
  buttons: { flexDirection: "row", justifyContent: "center", gap: 14 },
  strip: { flexDirection: "row", gap: 4 },
  frame: { flex: 1, borderRadius: 6 },
  thumbnail: { width: "100%", aspectRatio: 16 / 9, borderRadius: 6 },
});
