import { useEffect, useState } from "react";
import { Image, StyleSheet, View } from "react-native";

import {
  type ReceivedFile,
  type ReceivedShare,
  ShareReceiver,
} from "@crosstive/share-receiver";

import { bytes, Card, Empty, Label, Screen, useColors } from "../ui";

const isPicture = (file: ReceivedFile) =>
  file.mimeType?.startsWith("image/") === true;

/** Collects what other apps share to this one. */
export function ReadLater() {
  const colors = useColors();
  const [shares, setShares] = useState<ReceivedShare[]>([]);

  useEffect(() => {
    const subscription = ShareReceiver.onReceived((share) =>
      setShares((shares) => [share, ...shares]),
    );
    return () => subscription.remove();
  }, []);

  return (
    <Screen>
      {shares.length === 0 && (
        <Empty icon="download" color={colors.blue} title="Nothing here yet">
          Open a page in the browser or a photo, tap Share, and choose this app.
        </Empty>
      )}
      {shares.map((share, index) => (
        <Card key={index}>
          {share.title !== null && <Label kind="heading">{share.title}</Label>}
          {share.text !== null && <Label>{share.text}</Label>}
          {share.url !== null && <Label kind="muted">{share.url}</Label>}
          {share.files.some(isPicture) && (
            <View style={styles.pictures}>
              {share.files.filter(isPicture).map((file) => (
                <Image
                  key={file.uri}
                  source={{ uri: file.uri }}
                  style={styles.picture}
                />
              ))}
            </View>
          )}
          {share.files.map((file) => (
            <Label key={file.uri} kind="muted">
              {file.name}, {bytes(file.size)}
            </Label>
          ))}
          {share.unreadableFiles > 0 && (
            <Label kind="muted">
              Files that could not be read: {share.unreadableFiles}
            </Label>
          )}
        </Card>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  pictures: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  picture: { width: 96, height: 96, borderRadius: 8 },
});
