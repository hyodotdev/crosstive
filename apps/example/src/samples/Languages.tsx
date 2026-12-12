import { StyleSheet, View } from "react-native";

import { Localization } from "@crosstive/localization";

import { Card, Chip, Label, Row, Screen, useColors } from "../ui";

const now = new Date();

/** The user's languages in order, with how each writes a date and a number. */
export function Languages() {
  const colors = useColors();
  return (
    <Screen>
      <Label color={colors.muted}>
        From the system's settings, with the language you prefer first.
      </Label>
      {Localization.locales().map(({ tag, language, region }, index) => (
        <Card key={tag}>
          <View style={styles.name}>
            <Label kind="heading">{tag}</Label>
            {index === 0 && <Chip label="Preferred" color={colors.blue} />}
          </View>
          <Row label="Language" value={language} />
          <Row label="Region" value={region ?? "Any"} />
          <Row
            label="Today"
            value={now.toLocaleDateString(tag, { dateStyle: "long" })}
          />
          <Row
            label="Time"
            value={now.toLocaleTimeString(tag, { timeStyle: "short" })}
          />
          <Row label="Number" value={(1234567.89).toLocaleString(tag)} />
        </Card>
      ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  name: { flexDirection: "row", alignItems: "center", gap: 10 },
});
