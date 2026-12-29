import { useEffect, useState } from "react";
import { Image, Platform, StyleSheet, View } from "react-native";

import {
  type Asset,
  ImagePicker,
  ImagePickerError,
} from "@crosstive/image-picker";
import { MediaLibrary, MediaLibraryError } from "@crosstive/media-library";
import { Video } from "@crosstive/video";

import { Button, Empty, Label, Screen, useColors } from "../ui";

/** Takes a photo or a short video, and keeps it in the photo library. */
export function Camera() {
  const colors = useColors();
  const [taken, setTaken] = useState<Asset | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const attempt = async (action: () => Promise<string | null>) => {
    try {
      setMessage(await action());
    } catch (error) {
      if (
        !(error instanceof ImagePickerError) &&
        !(error instanceof MediaLibraryError)
      ) {
        throw error;
      }
      setMessage(
        error.code === "unavailable"
          ? "This device has no camera."
          : error.message,
      );
    }
  };

  // Android may end the app while its camera is open; the photo waits here.
  useEffect(() => {
    if (Platform.OS !== "android") return;
    attempt(async () => {
      const [asset] = await ImagePicker.pendingResultAndroid();
      if (asset) setTaken(asset);
      return null;
    });
  }, []);

  // The system's camera returns `null` when the user closes it.
  const takePhoto = () =>
    attempt(async () => {
      setTaken((await ImagePicker.capture()) ?? taken);
      return null;
    });
  const takeVideo = () =>
    attempt(async () => {
      const video = await ImagePicker.capture({
        kind: "video",
        maxDurationMs: 10_000,
      });
      setTaken(video ?? taken);
      return null;
    });
  const keep = (asset: Asset) =>
    attempt(async () => {
      await MediaLibrary.save(asset.uri);
      return "Saved to your photos";
    });

  return (
    <Screen>
      {taken === null ? (
        <Empty icon="camera" color={colors.red} title="Nothing taken yet">
          The photo stays in this app until you save it.
        </Empty>
      ) : (
        <>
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
          <Button
            icon="download"
            title="Save to my photos"
            onPress={() => keep(taken)}
          />
        </>
      )}
      <View style={styles.actions}>
        <Button
          quiet={taken !== null}
          icon="camera"
          title="Take a photo"
          onPress={takePhoto}
          style={styles.action}
        />
        <Button
          quiet
          icon="film"
          title="Take a video"
          onPress={takeVideo}
          style={styles.action}
        />
      </View>
      {message !== null && (
        <Label kind="muted" style={styles.centered}>
          {message}
        </Label>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  taken: {
    width: "100%",
    aspectRatio: 1,
    borderRadius: 18,
    resizeMode: "contain",
    backgroundColor: "#000",
  },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  action: { flexGrow: 1 },
  centered: { textAlign: "center" },
});
