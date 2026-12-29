import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

import { Brightness } from "@crosstive/brightness";
import { KeepAwake } from "@crosstive/keep-awake";
import { ScreenCapture } from "@crosstive/screen-capture";
import { Sharing } from "@crosstive/sharing";

import { platform } from "../platform";
import { Button, Card, Label, Progress, Row, Screen, useColors } from "../ui";

const TAG = "ticket";
const CODE = "CROSSTIVE-2026-1222";

/** Bars drawn from the code; they mean nothing to a scanner. */
const BARS = Array.from(CODE.repeat(3), (letter) => letter.charCodeAt(0) % 4);

/** The brightness of the screen, as the user and the app change it. */
function useBrightness() {
  const [brightness, setBrightness] = useState(0);
  useEffect(() => {
    Brightness.brightness().then(setBrightness);
    const changed = Brightness.onChanged((change) =>
      setBrightness(change.brightness),
    );
    return () => changed.remove();
  }, []);
  return brightness;
}

/** What the user captured of the screen. */
function useCapture() {
  const [recording, setRecording] = useState(false);
  const [screenshots, setScreenshots] = useState(0);
  useEffect(() => {
    ScreenCapture.isRecording().then(setRecording);
    const recorded = ScreenCapture.onRecordingChanged((change) =>
      setRecording(change.recording),
    );
    const taken = ScreenCapture.onScreenshotTaken(() =>
      setScreenshots((count) => count + 1),
    );
    return () => {
      recorded.remove();
      taken.remove();
    };
  }, []);
  return { recording, screenshots };
}

/** A ticket to show at a gate: bright, awake, and hard to copy. */
export function Ticket() {
  const colors = useColors();
  const [showing, setShowing] = useState(false);
  const brightness = useBrightness();
  const { recording, screenshots } = useCapture();

  useEffect(() => {
    if (!showing) {
      return;
    }
    Brightness.setBrightness(1);
    ScreenCapture.prevent(TAG);
    KeepAwake.activate(TAG);
    return () => {
      Brightness.restore();
      ScreenCapture.allow(TAG);
      KeepAwake.deactivate(TAG);
    };
  }, [showing]);

  // Drawn while the code is hidden, so a friend gets the event and not the ticket.
  const tellFriend = async () => {
    const { uri } = await ScreenCapture.capture({ view: "ticket" });
    await Sharing.share({ title: "Harbor Lights Festival", files: [uri] });
  };

  return (
    <Screen>
      <View nativeID="ticket">
        <Card style={styles.ticket}>
          <Label color="#65605A">Admit one</Label>
          <Label kind="heading" color="#1D1B18">
            Harbor Lights Festival
          </Label>
          <View style={[styles.code, !showing && styles.hidden]}>
            {BARS.map((bar, index) => (
              <View
                key={index}
                style={[styles.bar, { width: showing ? 1 + bar : 2 }]}
              />
            ))}
          </View>
          <Label kind="mono" color="#1D1B18">
            {showing ? CODE : "•••••••••"}
          </Label>
        </Card>
      </View>
      <Button
        icon={showing ? "check" : "ticket"}
        title={showing ? "Done" : "Show at the gate"}
        onPress={() => setShowing(!showing)}
      />
      {!showing && (
        <Button icon="upload" title="Tell a friend" onPress={tellFriend} />
      )}
      <Card>
        <Row label="Brightness" value={`${Math.round(brightness * 100)}%`} />
        <Progress value={brightness} color={colors.amber} />
        <Row label="Screen capture" value={showing ? "Kept out" : "Allowed"} />
        <Row label="Recording now" value={recording ? "Yes" : "No"} />
        <Row label="Screenshots you took" value={String(screenshots)} />
        <Label kind="muted">
          {platform === "ios"
            ? "iOS hides the ticket from recordings and the app switcher. It cannot stop a screenshot, but it tells the app."
            : "Android leaves the ticket out of screenshots, recordings, and the app switcher. From Android 14 it also tells the app of a screenshot."}
        </Label>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  // A scanner reads dark bars on white, in the dark appearance too.
  ticket: {
    alignItems: "center",
    paddingVertical: 28,
    backgroundColor: "#FFFFFF",
  },
  code: { flexDirection: "row", height: 110, gap: 2, marginVertical: 8 },
  hidden: { opacity: 0.08 },
  bar: { height: "100%", backgroundColor: "#1D1B18" },
});
