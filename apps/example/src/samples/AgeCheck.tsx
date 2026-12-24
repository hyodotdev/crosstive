import { useState } from "react";

import { AgeRange, AgeRangeError, type UserAge } from "@crosstive/age-range";

import { Button, Card, Label, Row, Screen, useColors } from "../ui";

const films = [
  { title: "The Lighthouse Cat", from: 0 },
  { title: "Night Train North", from: 13 },
  { title: "The Quiet House", from: 16 },
  { title: "Last Round", from: 18 },
];

const reasons: Partial<Record<AgeRangeError["code"], string>> = {
  unsupported: "This needs iOS 26, or Android with Google Play.",
  "play-unavailable": "Google Play answers only for an app installed from it.",
  "verification-required": "Confirm your age in Google Play first.",
};

const range = ({ atLeast, under }: UserAge) =>
  under === null ? `${atLeast} and older` : `${atLeast} to ${under - 1}`;

/** Shows the films that fit the age range the user shares. */
export function AgeCheck() {
  const colors = useColors();
  const [age, setAge] = useState<UserAge | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const ask = async () => {
    try {
      const shared = await AgeRange.request([13, 16, 18]);
      setAge(shared);
      setMessage(shared === null ? "No age was shared." : null);
    } catch (error) {
      if (!(error instanceof AgeRangeError)) throw error;
      setMessage(reasons[error.code] ?? error.message);
    }
  };

  return (
    <Screen>
      <Card>
        <Label kind="title">Tonight</Label>
        {films.map(({ title, from }) => {
          const fits = from <= (age?.atLeast ?? 0);
          return (
            <Label key={title} style={fits ? null : { color: colors.muted }}>
              {fits ? title : `From ${from}: ${title}`}
            </Label>
          );
        })}
      </Card>
      {age !== null && (
        <Card>
          <Row label="Age" value={range(age)} />
          <Row label="Told by" value={age.source ?? "Unknown"} />
        </Card>
      )}
      <Button icon="person" title="Share my age range" onPress={ask} />
      {message !== null && <Label kind="muted">{message}</Label>}
    </Screen>
  );
}
