import { useState } from "react";
import { Image, StyleSheet, View } from "react-native";

import {
  type ImageFile,
  ImageManipulator,
  ImageManipulatorError,
} from "@crosstive/image-manipulator";
import {
  type Asset,
  ImagePicker,
  ImagePickerError,
} from "@crosstive/image-picker";

import { Button, Card, Label, Row, Screen, Segmented } from "../ui";

const WIDTHS = [320, 640, 1280];

const sizeOf = ({ width, height }: { width: number; height: number }) =>
  `${width} × ${height}`;

/** Picks a photo, whole or cropped, and writes a smaller JPEG copy. */
export function PhotoResizer() {
  const [photo, setPhoto] = useState<Asset | null>(null);
  const [width, setWidth] = useState(640);
  const [copy, setCopy] = useState<ImageFile | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const resize = async (source: Asset, maxWidth: number) => {
    setWidth(maxWidth);
    setPhoto(source);
    setMessage(null);
    try {
      setCopy(await ImageManipulator.resize(source.uri, maxWidth, 0.8));
    } catch (error) {
      if (!(error instanceof ImageManipulatorError)) {
        throw error;
      }
      setCopy(null);
      setMessage(`No copy was made: ${error.code}`);
    }
  };

  const choose = async (picker: () => Promise<Asset | null | undefined>) => {
    try {
      const picked = await picker();
      if (picked) {
        await resize(picked, width);
      }
    } catch (error) {
      if (!(error instanceof ImagePickerError)) {
        throw error;
      }
      setMessage(error.message);
    }
  };
  // Nothing when the user closes the picker.
  const pick = () =>
    choose(async () => (await ImagePicker.pick("images", 1))[0]);
  const pickSquare = () =>
    choose(() => ImagePicker.pickCropped({ width: 1, height: 1 }));

  return (
    <Screen>
      {photo && (
        <Card>
          <Image
            source={{ uri: copy?.uri ?? photo.uri }}
            style={[styles.photo, { aspectRatio: photo.width / photo.height }]}
          />
          <Row label="Picked" value={sizeOf(photo)} />
          {copy && <Row label="Copy" value={sizeOf(copy)} />}
          <Segmented
            options={WIDTHS}
            value={width}
            onChange={(option) => resize(photo, option)}
            labelOf={(option) => `${option} px`}
          />
        </Card>
      )}
      {message && <Label kind="muted">{message}</Label>}
      <View style={styles.actions}>
        <Button icon="image" title="Pick a photo" onPress={pick} />
        <Button quiet icon="crop" title="Pick a square" onPress={pickSquare} />
      </View>
      <Label kind="muted">
        The system's picker needs no permission: the app sees only the photo you
        choose.
      </Label>
    </Screen>
  );
}

const styles = StyleSheet.create({
  photo: { width: "100%", maxHeight: 360, borderRadius: 12 },
  actions: { gap: 10 },
});
