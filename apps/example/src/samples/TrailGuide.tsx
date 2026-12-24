import { useEffect, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";

import { Image } from "@crosstive/image";
import { Pdf, PdfView, type PdfViewHandle } from "@crosstive/pdf";
import { WebBrowser } from "@crosstive/web-browser";

import { mediaUri } from "../assetUri";
import { content, Empty, Label, useColors } from "../ui";

/** A PDF guide with a strip of its pages to jump along. */
export function TrailGuide() {
  const colors = useColors();
  const view = useRef<PdfViewHandle>(null);
  const [guide] = useState(() =>
    mediaUri(require("../../assets/coastal-walks.pdf")),
  );
  const [page, setPage] = useState(0);
  const [previews, setPreviews] = useState<string[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const draw = async () => {
      const { pageCount } = await Pdf.info(guide);
      for (let index = 0; index < pageCount; index++) {
        const { uri } = await Pdf.render(guide, index, { maxSize: 240 });
        setPreviews((all) => [...all.slice(0, index), uri]);
      }
    };
    draw().catch(() => setFailed(true));
  }, [guide]);

  if (failed)
    return (
      <Empty icon="pin" color={colors.accent} title="No guide">
        The PDF did not open.
      </Empty>
    );

  return (
    <View style={[content, styles.fill]}>
      <PdfView
        ref={view}
        uri={guide}
        style={styles.fill}
        onPageChanged={({ page }) => setPage(page)}
        onLinkPressed={({ url }) => WebBrowser.open(url)}
        onFailed={() => setFailed(true)}
      />
      <ScrollView horizontal style={styles.strip}>
        {previews.map((uri, index) => (
          <Pressable
            key={uri}
            accessibilityRole="button"
            accessibilityLabel={`Page ${index + 1}`}
            accessibilityState={{ selected: index === page }}
            onPress={() => view.current?.goToPage(index)}
            style={[
              styles.preview,
              { borderColor: index === page ? colors.accent : colors.border },
            ]}
          >
            <Image source={uri} style={styles.picture} />
          </Pressable>
        ))}
      </ScrollView>
      <Label kind="muted">
        {`Page ${page + 1} of ${previews.length || 1}`}
      </Label>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  strip: { flexGrow: 0 },
  preview: { borderWidth: 2, borderRadius: 6, marginRight: 8, padding: 2 },
  picture: { width: 56, height: 79, borderRadius: 3 },
});
