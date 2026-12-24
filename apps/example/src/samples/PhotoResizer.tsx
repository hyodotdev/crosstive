import { useRef, useState } from "react";
import { Image, StyleSheet, View } from "react-native";

import {
  type EditStep,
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

/** Picks a photo, whole or cropped, and writes a smaller copy, turned or mirrored. */
export function PhotoResizer() {
  const [photo, setPhoto] = useState<Asset | null>(null);
  const [width, setWidth] = useState(640);
  const [steps, setSteps] = useState<EditStep[]>([]);
  const [copy, setCopy] = useState<ImageFile | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const newest = useRef(0);

  const copyOf = async (source: Asset, side: number, changes: EditStep[]) => {
    const call = ++newest.current;
    setWidth(side);
    setPhoto(source);
    setSteps(changes);
    setMessage(null);
    try {
      const made = await ImageManipulator.edit(source.uri, [
        { type: "resize", width: Math.min(side, source.width) },
        ...changes,
      ]);
      if (call === newest.current) setCopy(made);
    } catch (error) {
      if (!(error instanceof ImageManipulatorError)) {
        throw error;
      }
      if (call !== newest.current) return;
      setCopy(null);
      setMessage(`No copy was made: ${error.code}`);
    }
  };

  const change = (step: EditStep) =>
    photo && copyOf(photo, width, [...steps, step]);

  const choose = async (picker: () => Promise<Asset | null | undefined>) => {
    try {
      const picked = await picker();
      if (picked) {
        await copyOf(picked, width, []);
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

  const shown = copy ?? photo;

  return (
    <Screen>
      {photo && shown && (
        <Card>
          <Image
            source={{ uri: shown.uri }}
            style={[styles.photo, { aspectRatio: shown.width / shown.height }]}
          />
          <Row label="Picked" value={sizeOf(photo)} />
          {copy && <Row label="Copy" value={sizeOf(copy)} />}
          <Segmented
            options={WIDTHS}
            value={width}
            onChange={(option) => copyOf(photo, option, steps)}
            labelOf={(option) => `${option} px`}
          />
          <View style={styles.changes}>
            <Button
              quiet
              icon="rotate"
              title="Turn"
              style={styles.change}
              onPress={() => change({ type: "rotate", degrees: 90 })}
            />
            <Button
              quiet
              icon="flip"
              title="Mirror"
              style={styles.change}
              onPress={() => change({ type: "flip", direction: "horizontal" })}
            />
          </View>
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
  changes: { flexDirection: "row", gap: 10 },
  change: { flex: 1 },
});
