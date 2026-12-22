import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import {
  type ContentFit,
  Image,
  type ImageLoad,
  Images,
} from "@crosstive/image";

import { pictureUri } from "../assetUri";
import { platform } from "../platform";
import {
  Button,
  bytes,
  Card,
  focus,
  Label,
  Row,
  Screen,
  Segmented,
  useColors,
} from "../ui";

/** Pictures of the app, each with the BlurHash of its colors. */
const PICTURES = [
  {
    name: "Dawn",
    source: pictureUri(require("../../assets/pictures/dawn.jpg")),
    blurhash: "LlGtvzRks9xt=|jZayof0gt6S4Rj",
  },
  {
    name: "Lake",
    source: pictureUri(require("../../assets/pictures/lake.jpg")),
    blurhash: "LON_Gxxus.kX1SxaazRlJExaWCWC",
  },
  {
    name: "Dunes",
    source: pictureUri(require("../../assets/pictures/dunes.jpg")),
    blurhash: "TuPY33i^ae~ojEjFE2j[aen4a#a#",
  },
  {
    name: "Aurora",
    source: pictureUri(require("../../assets/pictures/aurora.jpg")),
    blurhash: "L73AA{RQofozysRjkCofe8WBkCjZ",
  },
  {
    name: "Meadow",
    source: pictureUri(require("../../assets/pictures/meadow.jpg")),
    blurhash: "L{GKRJR,oLt7%%WFj@oeIWfSfPax",
  },
  {
    name: "Dusk",
    source: pictureUri(require("../../assets/pictures/dusk.jpg")),
    blurhash: "TPC5AFogRk$,oLWV0{e.ofELR+oe",
  },
  {
    name: "Snow",
    source: pictureUri(require("../../assets/pictures/snow.jpg")),
    blurhash: "LZK.G0kDM|t8_NofWCa}0KoLj@WB",
  },
  {
    name: "Harbor",
    source: pictureUri(require("../../assets/pictures/harbor.jpg")),
    blurhash: "LYFZKGR-M|t70Oj@WBa}D*t6xZWC",
  },
  {
    name: "Canyon",
    source: pictureUri(require("../../assets/pictures/canyon.jpg")),
    blurhash: "L:OxzCofWVod~oogjZjYIokCjZae",
  },
];

const FITS: ContentFit[] = ["cover", "contain", "fill"];

const REMOTE = "https://crosstive.hyo.dev/devices.webp";
const REMOTE_BLURHASH = "L5Rfh2xb-;-;~Bni%gt7.8tR-=%M";

/** Browsers manage their own cache of pictures. */
const hasCache = platform !== "web";

/** A picture from the network, and the cache that keeps it. */
function Remote() {
  const [shown, setShown] = useState(false);
  const [size, setSize] = useState<number | null>(null);
  const [message, setMessage] = useState("Not loaded yet");

  const measure = async () => {
    if (hasCache) {
      setSize(await Images.diskCacheSize());
    }
  };
  useEffect(() => {
    measure();
  }, []);

  const prefetch = async () => {
    const arrived = await Images.prefetch([REMOTE]);
    setMessage(arrived ? "In the cache, ready to show" : "It did not arrive");
    await measure();
  };

  const clear = async () => {
    setShown(false);
    await Images.clearMemoryCache();
    await Images.clearDiskCache();
    setMessage("The cache is empty");
    await measure();
  };

  return (
    <Card>
      <Label kind="title">From the network</Label>
      {shown && (
        <Image
          source={REMOTE}
          blurhash={REMOTE_BLURHASH}
          transitionMs={400}
          contentFit="contain"
          description="The Crosstive example on a phone, a tablet, and a TV"
          onLoaded={({ from }) => {
            setMessage(
              from === "source"
                ? "Loaded from the network"
                : `Loaded from the ${from} cache`,
            );
            measure();
          }}
          onFailed={({ message: reason }) =>
            setMessage(`Not loaded: ${reason}`)
          }
          style={styles.remote}
        />
      )}
      <Label kind="muted">{message}</Label>
      {size !== null && <Row label="Cache on disk" value={bytes(size)} />}
      <View style={styles.actions}>
        <Button
          title={shown ? "Hide" : "Show"}
          onPress={() => setShown(!shown)}
          style={styles.action}
        />
        <Button
          quiet
          icon="download"
          title="Prefetch"
          onPress={prefetch}
          style={styles.action}
        />
      </View>
      {hasCache && (
        <Button quiet icon="trash" title="Clear the cache" onPress={clear} />
      )}
    </Card>
  );
}

/** A grid of pictures, one of them large, and one from the network. */
export function Pictures() {
  const colors = useColors();
  const [open, setOpen] = useState(PICTURES[0]);
  const [fit, setFit] = useState<ContentFit>("cover");
  const [load, setLoad] = useState<ImageLoad | null>(null);
  /** Counts how often the grid was loaded. */
  const [round, setRound] = useState(0);

  return (
    <Screen>
      <Card>
        <Image
          source={open.source}
          blurhash={open.blurhash}
          transitionMs={300}
          contentFit={fit}
          description={open.name}
          onLoaded={setLoad}
          style={[styles.large, { backgroundColor: colors.border }]}
        />
        <Row
          label={open.name}
          value={load ? `${load.width} × ${load.height}` : ""}
        />
        <Segmented options={FITS} value={fit} onChange={setFit} />
      </Card>
      <View key={round} style={styles.grid}>
        {PICTURES.map((picture) => (
          <Pressable
            key={picture.name}
            accessibilityRole="imagebutton"
            accessibilityLabel={`Open ${picture.name}`}
            onPress={() => setOpen(picture)}
            style={({ focused }) => [styles.cell, focus(focused, colors)]}
          >
            <Image
              source={picture.source}
              blurhash={picture.blurhash}
              cachePolicy="none"
              transitionMs={1500}
              style={styles.picture}
            />
          </Pressable>
        ))}
      </View>
      {/* A browser has these in memory by now, so they would not fade in. */}
      {hasCache && (
        <Button
          quiet
          icon="refresh"
          title="Load the grid again"
          onPress={() => setRound(round + 1)}
        />
      )}
      <Remote />
    </Screen>
  );
}

const styles = StyleSheet.create({
  large: { width: "100%", aspectRatio: 4 / 3, borderRadius: 12 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  cell: { flexBasis: "30%", flexGrow: 1, borderRadius: 12 },
  picture: { width: "100%", aspectRatio: 1, borderRadius: 12 },
  remote: { width: "100%", aspectRatio: 16 / 9, borderRadius: 12 },
  actions: { flexDirection: "row", gap: 10 },
  action: { flex: 1 },
});
