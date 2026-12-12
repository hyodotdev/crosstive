import { useEffect, useState } from "react";
import {
  FlatList,
  Image,
  Modal,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type ImageStyle,
  type StyleProp,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import {
  MediaLibrary,
  type Photo,
  type PhotoAccess,
} from "@crosstive/media-library";

import { Button, Empty, Label, useColors } from "../ui";

const PAGE = 30;
const COLUMNS = 3;
const GAP = 3;

/** A photo's JPEG copy, which MediaLibrary writes on first use. */
function Thumbnail({
  photo,
  size,
  style,
}: {
  photo: Photo;
  size: number;
  style: StyleProp<ImageStyle>;
}) {
  const { border } = useColors();
  const [uri, setUri] = useState<string | null>(null);
  useEffect(() => {
    let shown = true;
    MediaLibrary.thumbnail(photo.id, size).then(
      (file) => shown && setUri(file),
      // A photo deleted since the list loaded keeps its placeholder.
      () => undefined,
    );
    return () => {
      shown = false;
    };
  }, [photo.id, size]);
  return uri === null ? (
    <View style={[style, { backgroundColor: border }]} />
  ) : (
    <Image source={{ uri }} style={style} />
  );
}

/** Pages through the photo library, newest first. */
function usePhotos(readable: boolean) {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const more = async () => {
    if (!readable || loading || done) {
      return;
    }
    setLoading(true);
    const page = await MediaLibrary.photos(photos.length, PAGE);
    setPhotos([...photos, ...page]);
    setDone(page.length < PAGE);
    setLoading(false);
  };
  useEffect(() => {
    if (readable) {
      more();
    }
    // Only the first page loads on its own; the list asks for the rest.
  }, [readable]);
  return { photos, more, done };
}

/** One photo on the whole screen. */
function Viewer({ photo, onClose }: { photo: Photo; onClose: () => void }) {
  const { width, height } = useWindowDimensions();
  return (
    <SafeAreaView style={styles.viewer}>
      <Thumbnail
        photo={photo}
        size={Math.round(Math.max(width, height) * 2)}
        style={styles.full}
      />
      <View style={styles.details}>
        <Label color="#FFFFFF" style={styles.caption}>
          {photo.width} × {photo.height} ·{" "}
          {new Date(photo.created * 1000).toLocaleString()}
        </Label>
        <Button title="Close" onPress={onClose} />
      </View>
    </SafeAreaView>
  );
}

/** A grid of the photo library with a full-screen viewer. */
export function Gallery() {
  const colors = useColors();
  const [access, setAccess] = useState<PhotoAccess | null>(null);
  useEffect(() => {
    MediaLibrary.requestPermission().then(setAccess);
  }, []);
  const { photos, more, done } = usePhotos(
    access === "granted" || access === "limited",
  );
  const [open, setOpen] = useState<Photo | null>(null);
  const { width } = useWindowDimensions();
  const cell = Math.floor((width - GAP * (COLUMNS - 1)) / COLUMNS);

  if (access === "denied") {
    return (
      <Empty icon="photos" color={colors.teal} title="No access to your photos">
        Allow it in Settings to see them here.
      </Empty>
    );
  }
  return (
    <>
      <FlatList
        data={photos}
        numColumns={COLUMNS}
        keyExtractor={(photo) => photo.id}
        contentContainerStyle={styles.grid}
        columnWrapperStyle={styles.grid}
        onEndReached={more}
        onEndReachedThreshold={1}
        ListHeaderComponent={
          access === "limited" ? (
            <Label kind="muted" style={styles.limited}>
              You shared some of your photos with this app.
            </Label>
          ) : undefined
        }
        ListEmptyComponent={
          done ? (
            <Empty icon="photos" color={colors.teal} title="No photos">
              The photo library of this device is empty.
            </Empty>
          ) : undefined
        }
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="imagebutton"
            onPress={() => setOpen(item)}
          >
            <Thumbnail
              photo={item}
              size={256}
              style={{ width: cell, height: cell }}
            />
          </Pressable>
        )}
      />
      <Modal
        visible={open !== null}
        animationType="fade"
        onRequestClose={() => setOpen(null)}
      >
        {open !== null && <Viewer photo={open} onClose={() => setOpen(null)} />}
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  grid: { gap: GAP },
  limited: { padding: 14, textAlign: "center" },
  viewer: { flex: 1, backgroundColor: "#000" },
  full: { flex: 1, resizeMode: "contain" },
  details: { padding: 16, gap: 12 },
  caption: { textAlign: "center" },
});
