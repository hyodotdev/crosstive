import { useEffect, useState } from "react";
import { Image, Linking, Pressable, StyleSheet, View } from "react-native";

import {
  Camera,
  CameraError,
  type CameraFailure,
  type CameraInfo,
  type CameraMode,
  type CameraSide,
  CameraView,
} from "@crosstive/camera";
import { Video } from "@crosstive/video";

import { platform } from "../platform";
import {
  Button,
  Card,
  Empty,
  IconButton,
  Label,
  Row,
  Screen,
  Segmented,
  Toggle,
  useColors,
} from "../ui";

type Taken = { uri: string; kind: CameraMode; about: string };

/** A camera of the app's own: photos, videos, zoom, and focus at a tap. */
export function Viewfinder() {
  const colors = useColors();
  const [asked, setAsked] = useState(false);
  const [camera, setCamera] = useState<CameraInfo | null>(null);
  const [failure, setFailure] = useState<CameraFailure | null>(null);
  const [side, setSide] = useState<CameraSide>("back");
  const [mode, setMode] = useState<CameraMode>("photo");
  const [flash, setFlash] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [recording, setRecording] = useState(false);
  const [taken, setTaken] = useState<Taken | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    // The view says what is wrong.
    Camera.requestPermission()
      .catch(console.warn)
      .finally(() => setAsked(true));
  }, []);

  const attempt = async (action: () => Promise<Taken>) => {
    setMessage(null);
    try {
      setTaken(await action());
    } catch (error) {
      if (!(error instanceof CameraError)) throw error;
      setMessage(error.message);
    }
  };

  const takePhoto = () =>
    attempt(async () => {
      const { uri, width, height } = await Camera.takePhoto();
      return { uri, kind: "photo", about: `${width} × ${height}` };
    });

  const record = () =>
    attempt(async () => {
      const sound = await Camera.requestMicrophonePermission();
      setRecording(true);
      try {
        const { uri, durationMs } = await Camera.record({
          muted: sound !== "granted",
          maxDurationMs: 15_000,
        });
        return {
          uri,
          kind: "video",
          about: `${(durationMs / 1000).toFixed(1)} seconds`,
        };
      } finally {
        setRecording(false);
      }
    });

  if (taken !== null) {
    return (
      <Screen>
        {taken.kind === "video" ? (
          <Video
            source={taken.uri}
            controls
            contentFit="contain"
            style={styles.taken}
          />
        ) : (
          <Image source={{ uri: taken.uri }} style={styles.taken} />
        )}
        <Card>
          <Row
            label={taken.kind === "photo" ? "Size" : "Length"}
            value={taken.about}
          />
        </Card>
        <Button title="Take another" onPress={() => setTaken(null)} />
      </Screen>
    );
  }
  if (!asked || failure !== null) {
    const denied = failure?.reason === "permission-denied";
    return (
      <Screen>
        <Empty icon="camera" color={colors.red} title="No picture yet">
          {failure === null
            ? "Allow the camera to look through it."
            : denied
              ? "Allow the camera in Settings to look through it."
              : failure.message}
        </Empty>
        {denied && platform !== "web" && (
          <Button title="Settings" onPress={() => Linking.openSettings()} />
        )}
        {failure !== null && (
          <Button quiet title="Try again" onPress={() => setFailure(null)} />
        )}
      </Screen>
    );
  }

  const steps = [0.5, 1, 2, 5].filter(
    (step) => camera && step >= camera.minZoom && step <= camera.maxZoom,
  );
  return (
    <Screen>
      <Pressable
        accessibilityLabel="Focus here"
        onPress={({ nativeEvent }) =>
          Camera.focus(nativeEvent.locationX, nativeEvent.locationY)
        }
      >
        <CameraView
          pointerEvents="none"
          style={styles.camera}
          side={side}
          mode={mode}
          flash={flash ? "on" : "off"}
          zoom={zoom}
          onStarted={setCamera}
          onFailed={setFailure}
        />
      </Pressable>
      <Segmented
        options={["photo", "video"] as const}
        labelOf={(option) => (option === "photo" ? "Photo" : "Video")}
        value={mode}
        onChange={setMode}
      />
      <View style={styles.actions}>
        <Button
          icon={mode === "photo" ? "camera" : recording ? "stop" : "film"}
          title={mode === "photo" ? "Take" : recording ? "Stop" : "Record"}
          onPress={
            mode === "photo"
              ? takePhoto
              : recording
                ? Camera.stopRecording
                : record
          }
          disabled={camera === null}
          style={styles.action}
        />
        <IconButton
          icon="flip"
          label="Use the other camera"
          color={colors.accent}
          onPress={() => {
            setSide(side === "back" ? "front" : "back");
            setZoom(1);
          }}
        />
      </View>
      {steps.length > 1 && (
        <Segmented
          options={steps}
          labelOf={(step) => `${step}×`}
          value={zoom}
          onChange={setZoom}
        />
      )}
      {camera?.hasTorch && mode === "photo" && (
        <Toggle label="Flash" value={flash} onChange={setFlash} />
      )}
      {message !== null && (
        <Label kind="muted" style={styles.centered}>
          {message}
        </Label>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  camera: { width: "100%", aspectRatio: 3 / 4, borderRadius: 18 },
  taken: {
    width: "100%",
    aspectRatio: 3 / 4,
    borderRadius: 18,
    resizeMode: "contain",
    backgroundColor: "#000",
  },
  actions: { flexDirection: "row", alignItems: "center", gap: 10 },
  action: { flexGrow: 1 },
  centered: { textAlign: "center" },
});
