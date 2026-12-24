import { useState } from "react";
import { Image, Linking, ScrollView, StyleSheet } from "react-native";

import {
  DocumentScanner,
  DocumentScannerError,
  type ScannedDocument,
} from "@crosstive/document-scanner";
import { Sharing } from "@crosstive/sharing";

import { Button, Card, Empty, Label, Row, Screen, useColors } from "../ui";

/** Scans paper into pages and shares them as one PDF. */
export function PaperScanner() {
  const colors = useColors();
  const [document, setDocument] = useState<ScannedDocument | null>(null);
  const [error, setError] = useState<DocumentScannerError | null>(null);

  const scan = async () => {
    setError(null);
    try {
      // Nothing when the user leaves the scanner.
      const scanned = await DocumentScanner.scan({ pdf: true });
      if (scanned !== null) {
        setDocument(scanned);
      }
    } catch (failure) {
      if (!(failure instanceof DocumentScannerError)) {
        throw failure;
      }
      setError(failure);
    }
  };

  const pdf = document?.pdfUri;
  return (
    <Screen>
      {document === null ? (
        <Empty icon="note" color={colors.teal} title="Scan a page">
          Hold the phone over a letter or a receipt. The scanner finds its edges
          and straightens it.
        </Empty>
      ) : (
        <Card>
          <ScrollView horizontal contentContainerStyle={styles.pages}>
            {document.pages.map((page) => (
              <Image
                key={page.uri}
                source={{ uri: page.uri }}
                style={[
                  styles.page,
                  {
                    aspectRatio: page.width / page.height,
                    borderColor: colors.border,
                  },
                ]}
              />
            ))}
          </ScrollView>
          <Row label="Pages" value={String(document.pages.length)} />
        </Card>
      )}
      {pdf != null && (
        <Button
          icon="upload"
          title="Share the PDF"
          onPress={() => Sharing.share({ files: [pdf] })}
        />
      )}
      <Button
        quiet={pdf != null}
        icon="camera"
        title={document === null ? "Scan" : "Scan again"}
        onPress={scan}
      />
      {error !== null && (
        <Label kind="muted" style={styles.centered}>
          {error.code === "permission-denied"
            ? "Allow the camera in Settings to scan with it."
            : error.code === "unavailable"
              ? "This device cannot scan. Try it on a phone."
              : error.message}
        </Label>
      )}
      {error?.code === "permission-denied" && (
        <Button title="Settings" onPress={() => Linking.openSettings()} />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  pages: { gap: 12 },
  page: { height: 280, borderRadius: 8, borderWidth: 1 },
  centered: { textAlign: "center" },
});
