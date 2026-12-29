import { useEffect, useState } from "react";

import { ImagePicker, ImagePickerError } from "@crosstive/image-picker";
import {
  VideoCompressor,
  VideoCompressorError,
  type VideoCompressorErrorCode,
  type VideoMetadata,
} from "@crosstive/video-compressor";

import {
  Button,
  bytes,
  Card,
  clock,
  Empty,
  Label,
  Progress,
  Row,
  Screen,
  Segmented,
  useColors,
} from "../ui";

/** The longest side of the copy, in pixels. */
const SIDES = [480, 854, 1280];

const REASONS: Record<VideoCompressorErrorCode, string> = {
  unreadable: "This file holds no video the device can read.",
  busy: "Another video is being compressed.",
  cancelled: "Stopped. The video is as it was.",
  failed: "The device could not write the copy.",
};

const describe = ({ width, height, size }: VideoMetadata) =>
  `${width} × ${height}, ${bytes(size)}`;

/** Picks a video and makes a smaller copy of it. */
export function SmallerVideo() {
  const colors = useColors();
  const [video, setVideo] = useState<VideoMetadata | null>(null);
  const [copy, setCopy] = useState<VideoMetadata | null>(null);
  const [side, setSide] = useState(854);
  /** From 0 to 1 while a copy is made. */
  const [progress, setProgress] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const progressed = VideoCompressor.onProgressed((event) =>
      setProgress((current) => (current === null ? null : event.progress)),
    );
    return () => {
      progressed.remove();
      // Leaving the screen stops a copy in progress.
      VideoCompressor.cancel();
    };
  }, []);

  /** Runs one step and shows why it failed. */
  const attempt = async (step: () => Promise<void>) => {
    setMessage(null);
    try {
      await step();
    } catch (error) {
      if (error instanceof ImagePickerError) {
        setMessage(`Nothing picked: ${error.message}`);
      } else if (error instanceof VideoCompressorError) {
        setMessage(REASONS[error.code]);
      } else {
        throw error;
      }
    }
  };

  const pick = () =>
    attempt(async () => {
      // Empty when the user closes the picker.
      const [picked] = await ImagePicker.pick({ media: "videos" });
      if (picked) {
        setCopy(null);
        setVideo(await VideoCompressor.metadata(picked.uri));
      }
    });

  const compress = (original: VideoMetadata) =>
    attempt(async () => {
      setCopy(null);
      setProgress(0);
      try {
        const made = await VideoCompressor.compress(original.uri, {
          maxSize: side,
        });
        if (made.uri === original.uri) {
          setMessage("It is already this small, so there is no copy.");
        } else {
          setCopy(made);
        }
      } finally {
        setProgress(null);
      }
    });

  return (
    <Screen>
      {video === null ? (
        <Empty icon="compress" color={colors.blue} title="Pick a video">
          {message ??
            "The app makes a smaller copy on this device, ready to upload."}
        </Empty>
      ) : (
        <Card>
          <Row label="Length" value={clock(video.durationMs)} />
          <Row label="Video" value={describe(video)} />
          {copy && (
            <>
              <Row label="Copy" value={describe(copy)} />
              {copy.size < video.size ? (
                <>
                  <Progress
                    value={copy.size / video.size}
                    color={colors.green}
                  />
                  <Label kind="title" color={colors.green}>
                    {Math.round((1 - copy.size / video.size) * 100)}% smaller
                  </Label>
                </>
              ) : (
                <Label kind="muted">
                  This video was small already: upload it as it is.
                </Label>
              )}
            </>
          )}
          {progress === null ? (
            <>
              <Segmented
                options={SIDES}
                value={side}
                onChange={setSide}
                labelOf={(option) => `${option} px`}
              />
              <Button
                icon="compress"
                title="Make it smaller"
                onPress={() => compress(video)}
              />
            </>
          ) : (
            <>
              <Progress value={progress} color={colors.accent} />
              <Button
                quiet
                icon="stop"
                title={`Stop at ${Math.round(progress * 100)}%`}
                onPress={() => VideoCompressor.cancel()}
              />
            </>
          )}
          {message !== null && <Label kind="muted">{message}</Label>}
        </Card>
      )}
      <Button
        quiet={video !== null}
        icon="film"
        title="Pick a video"
        onPress={pick}
        disabled={progress !== null}
      />
    </Screen>
  );
}
