import { useRef, useState } from "react";
import { Image, Pressable, StyleSheet, View } from "react-native";

import { Clipboard } from "@crosstive/clipboard";
import {
  type Asset,
  ImagePicker,
  ImagePickerError,
} from "@crosstive/image-picker";
import {
  type RecognizedText,
  TextRecognition,
  TextRecognitionError,
} from "@crosstive/text-recognition";

import { Button, Card, Empty, Label, Screen, soft, useColors } from "../ui";

/** Finds the text in a photo and copies the line the user taps. */
export function TextInPhotos() {
  const colors = useColors();
  const [photo, setPhoto] = useState<Asset | null>(null);
  const [found, setFound] = useState<RecognizedText | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [width, setWidth] = useState(0);

  const newest = useRef(0);

  const choose = async () => {
    let call = newest.current;
    try {
      const [picked] = await ImagePicker.pick("images", 1);
      if (picked === undefined) {
        return;
      }
      call = ++newest.current;
      setPhoto(picked);
      setFound(null);
      setMessage("Reading…");
      const text = await TextRecognition.read(picked.uri);
      if (call !== newest.current) return;
      setFound(text);
      setMessage(
        text.lines.length === 0
          ? "There is no text in this photo."
          : "Tap a line to copy it.",
      );
    } catch (error) {
      if (
        !(error instanceof TextRecognitionError) &&
        !(error instanceof ImagePickerError)
      ) {
        throw error;
      }
      if (call === newest.current) setMessage(error.message);
    }
  };

  const copy = async (text: string) => {
    await Clipboard.setText(text);
    setMessage(`Copied “${text}”.`);
  };

  const scale = photo === null ? 0 : width / photo.width;
  return (
    <Screen>
      {photo === null ? (
        <Empty icon="image" color={colors.violet} title="Read a photo">
          Pick a photo of a sign, a menu, or a letter. It is read on this
          device.
        </Empty>
      ) : (
        <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
          <Image
            source={{ uri: photo.uri }}
            style={[styles.photo, { aspectRatio: photo.width / photo.height }]}
          />
          {found?.lines.map(({ text, frame }, index) => (
            <Pressable
              key={index}
              accessibilityRole="button"
              accessibilityLabel={text}
              onPress={() => copy(text)}
              style={[
                styles.line,
                {
                  left: frame.x * scale,
                  top: frame.y * scale,
                  width: frame.width * scale,
                  height: frame.height * scale,
                  backgroundColor: soft(colors.violet),
                  borderColor: colors.violet,
                },
              ]}
            />
          ))}
        </View>
      )}
      {message !== null && (
        <Label kind="muted" style={styles.centered}>
          {message}
        </Label>
      )}
      {found !== null && found.lines.length > 0 && (
        <Card>
          <Label selectable>{found.text}</Label>
          <Button
            quiet
            icon="clipboard"
            title="Copy all"
            onPress={() => copy(found.text)}
          />
        </Card>
      )}
      <Button
        icon="photos"
        title={photo === null ? "Choose a photo" : "Choose another"}
        onPress={choose}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  photo: { width: "100%", borderRadius: 12 },
  line: { position: "absolute", borderWidth: 1, borderRadius: 3 },
  centered: { textAlign: "center" },
});
