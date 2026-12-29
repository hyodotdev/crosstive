import { useRef, useState } from "react";
import { StyleSheet } from "react-native";

import { ImagePicker, ImagePickerError } from "@crosstive/image-picker";
import {
  LivePhotoView,
  type LivePhotoViewHandle,
} from "@crosstive/live-photos";

import { mediaUri } from "../assetUri";
import { Button, Card, Label, Screen, Toggle } from "../ui";

const evening = () => ({
  photo: mediaUri(require("../../assets/evening-sea.jpg"), "drawable"),
  video: mediaUri(require("../../assets/evening-sea.mov")),
  shape: 3 / 4,
});

/** A photo that moves while you press it. */
export function LivePhoto() {
  const view = useRef<LivePhotoViewHandle>(null);
  const [shown, setShown] = useState(evening);
  const [muted, setMuted] = useState(false);
  const [message, setMessage] = useState("Press the photo and hold it.");

  const choose = async () => {
    try {
      const [chosen] = await ImagePicker.pick({ media: "live-photos" });
      if (!chosen) return;
      if (!chosen.videoUri) return setMessage("That photo does not move.");
      setShown({
        photo: chosen.uri,
        video: chosen.videoUri,
        shape: chosen.width / chosen.height,
      });
    } catch (error) {
      if (!(error instanceof ImagePickerError)) throw error;
      setMessage(error.message);
    }
  };

  return (
    <Screen>
      <LivePhotoView
        ref={view}
        style={[styles.photo, { aspectRatio: shown.shape }]}
        photoUri={shown.photo}
        videoUri={shown.video}
        contentFit="cover"
        muted={muted}
        onLoaded={() => setMessage("Press the photo and hold it.")}
        onStarted={() => setMessage("It plays.")}
        onEnded={() => setMessage("Press the photo and hold it.")}
        onFailed={({ reason }) => setMessage(`It cannot play: ${reason}.`)}
      />
      <Label kind="muted">{message}</Label>
      <Card>
        <Toggle label="Without sound" value={muted} onChange={setMuted} />
      </Card>
      <Button
        icon="play"
        title="Play once"
        onPress={() => view.current?.play()}
      />
      <Button icon="photos" title="Choose a photo" quiet onPress={choose} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  photo: { width: "100%", borderRadius: 20, overflow: "hidden" },
});
