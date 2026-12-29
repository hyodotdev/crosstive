import { useEffect, useState } from "react";
import {
  FlatList,
  Image,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
  type ImageStyle,
  type StyleProp,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import {
  type LibraryVideo,
  MediaLibrary,
  MediaLibraryError,
  type Photo,
  type MediaLibraryPermission,
} from "@crosstive/media-library";

import { Button, Empty, Label, Segmented, useColors } from "../ui";

const PAGE = 30;
const COLUMNS = 3;
const GAP = 3;

type Kind = "photos" | "videos";
type Item = Photo | LibraryVideo;

/** The item's JPEG copy, which MediaLibrary writes on first use. */
function Thumbnail({
  item,
  size,
  style,
}: {
  item: Item;
  size: number;
  style: StyleProp<ImageStyle>;
}) {
  const { border } = useColors();
  const [uri, setUri] = useState<string | null>(null);
  useEffect(() => {
    let shown = true;
    MediaLibrary.thumbnail(item.id, size).then(
      (file) => shown && setUri(file),
      // One deleted since the list loaded keeps its placeholder.
      () => undefined,
    );
    return () => {
      shown = false;
    };
  }, [item.id, size]);
  return uri === null ? (
    <View style={[style, { backgroundColor: border }]} />
  ) : (
    <Image source={{ uri }} style={style} />
  );
}

/** Pages through the photos or the videos, newest first. */
function useLibrary(kind: Kind) {
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const more = async () => {
    if (loading || done) {
      return;
    }
    setLoading(true);
    try {
      const page: Item[] = await MediaLibrary[kind]({
        offset: items.length,
        limit: PAGE,
      });
      setItems([...items, ...page]);
      setDone(page.length < PAGE);
      setProblem(null);
    } catch (error) {
      if (!(error instanceof MediaLibraryError)) {
        throw error;
      }
      setProblem(error.message);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    more();
    // Only the first page loads on its own; the list asks for the rest.
  }, []);
  const drop = (id: string) => setItems(items.filter((item) => item.id !== id));
  return { items, more, done, drop, problem };
}

const seconds = (item: Item) =>
  "durationMs" in item ? `${Math.round(item.durationMs / 1000)} s · ` : "";

/** One photo, or a picture of one video, on the whole screen. */
function Viewer({
  item,
  onClose,
  onDelete,
}: {
  item: Item;
  onClose: () => void;
  onDelete: () => void;
}) {
  const { width, height } = useWindowDimensions();
  return (
    <SafeAreaView style={styles.viewer}>
      <Thumbnail
        item={item}
        size={Math.round(Math.max(width, height) * 2)}
        style={styles.full}
      />
      <View style={styles.details}>
        <Label color="#FFFFFF" style={styles.caption}>
          {seconds(item)}
          {item.width} × {item.height}
          {item.createdAt !== null &&
            ` · ${new Date(item.createdAt).toLocaleString()}`}
        </Label>
        {!Platform.isTV && (
          <Button quiet icon="trash" title="Delete" onPress={onDelete} />
        )}
        <Button title="Close" onPress={onClose} />
      </View>
    </SafeAreaView>
  );
}

/** A grid of the photos or the videos with a full-screen viewer. */
function Grid({ kind, limited }: { kind: Kind; limited: boolean }) {
  const colors = useColors();
  const { items, more, done, drop, problem } = useLibrary(kind);
  const [open, setOpen] = useState<Item | null>(null);
  const { width } = useWindowDimensions();
  const cell = Math.floor((width - GAP * (COLUMNS - 1)) / COLUMNS);

  // The system asks the user first.
  const remove = async (item: Item) => {
    try {
      if (!(await MediaLibrary.remove([item.id]))) {
        return;
      }
    } catch (error) {
      // Another app deleted it first, so it goes from the grid too.
      if (!(error instanceof MediaLibraryError) || error.code !== "not-found") {
        throw error;
      }
    }
    drop(item.id);
    setOpen(null);
  };

  return (
    <>
      <FlatList
        data={items}
        numColumns={COLUMNS}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.grid}
        columnWrapperStyle={styles.grid}
        onEndReached={more}
        onEndReachedThreshold={1}
        ListHeaderComponent={
          limited ? (
            <Label kind="muted" style={styles.limited}>
              You shared some of your {kind} with this app.
            </Label>
          ) : undefined
        }
        ListEmptyComponent={
          done ? (
            <Empty icon="photos" color={colors.teal} title={`No ${kind}`}>
              The library of this device has none.
            </Empty>
          ) : problem !== null ? (
            <Empty
              icon="photos"
              color={colors.teal}
              title={`No access to your ${kind}`}
            >
              {problem}
            </Empty>
          ) : undefined
        }
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="imagebutton"
            onPress={() => setOpen(item)}
          >
            <Thumbnail
              item={item}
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
        {open !== null && (
          <Viewer
            item={open}
            onClose={() => setOpen(null)}
            onDelete={() => remove(open)}
          />
        )}
      </Modal>
    </>
  );
}

/** The photo library: its photos and its videos. */
export function Gallery() {
  const colors = useColors();
  const [access, setAccess] = useState<MediaLibraryPermission | null>(null);
  const [kind, setKind] = useState<Kind>("photos");
  useEffect(() => {
    MediaLibrary.requestPermission().then(setAccess);
  }, []);

  if (access === null) {
    return null;
  }
  if (access === "denied") {
    return (
      <Empty icon="photos" color={colors.teal} title="No access to your photos">
        Allow it in Settings to see them here.
      </Empty>
    );
  }
  return (
    <>
      <View style={styles.kinds}>
        <Segmented
          options={["photos", "videos"] as const}
          value={kind}
          onChange={setKind}
          labelOf={(option) => (option === "photos" ? "Photos" : "Videos")}
        />
      </View>
      <Grid key={kind} kind={kind} limited={access === "limited"} />
    </>
  );
}

const styles = StyleSheet.create({
  kinds: { padding: 12 },
  grid: { gap: GAP },
  limited: { padding: 14, textAlign: "center" },
  viewer: { flex: 1, backgroundColor: "#000" },
  full: { flex: 1, resizeMode: "contain" },
  details: { padding: 16, gap: 12 },
  caption: { textAlign: "center" },
});
