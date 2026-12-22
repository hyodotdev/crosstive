import { useEffect, useState } from "react";
import { Linking, StyleSheet } from "react-native";

import {
  type Barcode,
  BarcodeScanner,
  BarcodeScannerError,
  BarcodeScannerView,
  type CameraFailure,
} from "@crosstive/barcode-scanner";
import { Clipboard } from "@crosstive/clipboard";
import { ImagePicker, ImagePickerError } from "@crosstive/image-picker";

import { platform } from "../platform";
import {
  Button,
  Card,
  Empty,
  Label,
  Row,
  Screen,
  Toggle,
  useColors,
} from "../ui";

type Camera = "asking" | "asked" | "missing";

/** Asks for the camera, where there is one. */
async function askForCamera(): Promise<Camera> {
  if (!(await BarcodeScanner.available())) {
    return "missing";
  }
  // The view says what is wrong.
  await BarcodeScanner.requestPermission().catch(console.warn);
  return "asked";
}

/** What a code holds, and what to do with it. */
function Found({ code, onNext }: { code: Barcode; onNext: () => void }) {
  const [copied, setCopied] = useState(false);
  return (
    <Card>
      <Label kind="heading" selectable>
        {code.value}
      </Label>
      <Row label="Kind" value={code.format} />
      {/^https?:\/\//.test(code.value) && (
        <Button
          icon="browser"
          title="Open the page"
          onPress={() => Linking.openURL(code.value)}
        />
      )}
      <Button
        quiet
        icon="clipboard"
        title={copied ? "Copied" : "Copy"}
        onPress={async () => {
          await Clipboard.setText(code.value);
          setCopied(true);
        }}
      />
      <Button quiet title="Scan another" onPress={onNext} />
    </Card>
  );
}

/** Reads QR codes and barcodes from the camera, or from a picture. */
export function Scanner() {
  const colors = useColors();
  const [camera, setCamera] = useState<Camera>("asking");
  const [code, setCode] = useState<Barcode | null>(null);
  const [torch, setTorch] = useState(false);
  const [hasTorch, setHasTorch] = useState(false);
  const [failure, setFailure] = useState<CameraFailure | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const denied = failure?.reason === "permission-denied";
  useEffect(() => {
    askForCamera().then(setCamera);
  }, []);

  const readPicture = async () => {
    setMessage(null);
    try {
      const [picture] = await ImagePicker.pick("images", 1);
      if (picture === undefined) {
        return;
      }
      const [first] = await BarcodeScanner.read(picture.uri);
      if (first === undefined) {
        setMessage("There is no code in that picture.");
      } else {
        setCode(first);
      }
    } catch (error) {
      if (
        !(error instanceof BarcodeScannerError) &&
        !(error instanceof ImagePickerError)
      ) {
        throw error;
      }
      setMessage(
        error.code === "unavailable"
          ? "This browser cannot read codes."
          : error.message,
      );
    }
  };

  if (code !== null) {
    return (
      <Screen>
        <Found code={code} onNext={() => setCode(null)} />
      </Screen>
    );
  }
  return (
    <Screen>
      {camera === "asked" ? (
        <>
          <BarcodeScannerView
            style={styles.camera}
            torch={torch}
            onStarted={(info) => {
              setHasTorch(info.hasTorch);
              setFailure(null);
            }}
            onScanned={setCode}
            onFailed={setFailure}
          />
          {failure !== null && (
            <Label kind="muted" style={styles.centered}>
              {denied
                ? "Allow the camera in Settings to scan with it."
                : failure.message}
            </Label>
          )}
          {denied && platform !== "web" && (
            <Button title="Settings" onPress={() => Linking.openSettings()} />
          )}
          {hasTorch && (
            <Toggle label="Light" value={torch} onChange={setTorch} />
          )}
        </>
      ) : (
        <Empty icon="qr" color={colors.blue} title="Scan a code">
          {camera === "asking"
            ? "Allow the camera to scan with it."
            : "There is no camera to scan with here. A picture of a code works on a phone."}
        </Empty>
      )}
      <Button quiet icon="image" title="Read a picture" onPress={readPicture} />
      {message !== null && (
        <Label kind="muted" style={styles.centered}>
          {message}
        </Label>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  camera: { width: "100%", aspectRatio: 1, borderRadius: 18 },
  centered: { textAlign: "center" },
});
