import { StyleSheet, View } from "react-native";

import { Haptics, type ImpactStyle, type Outcome } from "@crosstive/haptics";

import { Button, Card, Label, Screen } from "../ui";

const IMPACTS: ImpactStyle[] = ["light", "medium", "heavy", "soft", "rigid"];
const OUTCOMES: Outcome[] = ["success", "warning", "error"];

/** One button for each pattern Haptics plays. */
export function Touch() {
  return (
    <Screen>
      <Card>
        <Label kind="title">Impact</Label>
        <Label kind="muted">
          Something on the screen meets something else.
        </Label>
        <View style={styles.buttons}>
          {IMPACTS.map((style) => (
            <Button
              key={style}
              quiet
              title={style}
              onPress={() => Haptics.impact(style)}
            />
          ))}
        </View>
      </Card>
      <Card>
        <Label kind="title">Notification</Label>
        <Label kind="muted">A task ended, well or not.</Label>
        <View style={styles.buttons}>
          {OUTCOMES.map((outcome) => (
            <Button
              key={outcome}
              quiet
              title={outcome}
              onPress={() => Haptics.notification(outcome)}
            />
          ))}
        </View>
      </Card>
      <Card>
        <Label kind="title">Selection</Label>
        <Label kind="muted">A picker moves to its next value.</Label>
        <Button quiet title="tick" onPress={() => Haptics.selection()} />
      </Card>
      <Label kind="muted">
        A simulator and a device without a vibration motor stay still.
      </Label>
    </Screen>
  );
}

const styles = StyleSheet.create({
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
});
