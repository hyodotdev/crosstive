import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import {
  StoreReview,
  StoreReviewError,
  type StoreReviewErrorCode,
} from "@crosstive/store-review";

import { Button, Card, Icon, Label, Progress, Screen, useColors } from "../ui";

const HABITS = ["Drink a glass of water", "Walk outside", "Read ten pages"];

/** The example is in no store, so the button opens Apple's TestFlight on iOS. */
const APP_STORE_ID = "899247664";

const REASONS: Record<StoreReviewErrorCode, string> = {
  busy: "The app is not on the screen.",
  unavailable: "This device has no store to ask.",
  "invalid-input": "The App Store ID is not a number.",
  failed: "The store did not answer. It knows only an app it installed.",
};

/** Asks for a rating once every habit of the day is done. */
export function RateThisApp() {
  const colors = useColors();
  const [done, setDone] = useState<string[]>([]);
  const [message, setMessage] = useState<string | null>(null);

  const attempt = async (action: () => Promise<void>, success: string) => {
    try {
      await action();
      setMessage(success);
    } catch (error) {
      if (!(error instanceof StoreReviewError)) {
        throw error;
      }
      setMessage(REASONS[error.code]);
    }
  };

  const toggle = (habit: string) => {
    const next = done.includes(habit)
      ? done.filter((other) => other !== habit)
      : [...done, habit];
    setDone(next);
    if (next.length === HABITS.length) {
      attempt(
        () => StoreReview.request(),
        "The store was asked. It decides whether you see its question.",
      );
    }
  };

  return (
    <Screen>
      <Card>
        <Label kind="heading">Today</Label>
        <Progress value={done.length / HABITS.length} color={colors.green} />
        {HABITS.map((habit) => {
          const checked = done.includes(habit);
          return (
            <Pressable
              key={habit}
              accessibilityRole="checkbox"
              accessibilityState={{ checked }}
              onPress={() => toggle(habit)}
              style={({ pressed }) => [styles.habit, pressed && styles.pressed]}
            >
              <View
                style={[
                  styles.box,
                  { borderColor: checked ? colors.green : colors.border },
                  checked && { backgroundColor: colors.green },
                ]}
              >
                {checked && <Icon name="check" color={colors.card} size={16} />}
              </View>
              <Label>{habit}</Label>
            </Pressable>
          );
        })}
        <Label kind="muted">
          {message ??
            "Finishing all three is a good moment, so the app then asks for a rating."}
        </Label>
      </Card>
      <Button
        quiet
        icon="star"
        title="Write a review"
        onPress={() =>
          attempt(
            () =>
              StoreReview.openStorePage({
                appStoreIdIOS: APP_STORE_ID,
                writeReview: true,
              }),
            "Opened the store",
          )
        }
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  habit: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 40,
  },
  pressed: { opacity: 0.6 },
  box: {
    width: 26,
    height: 26,
    borderRadius: 8,
    borderWidth: 2,
    alignItems: "center",
    justifyContent: "center",
  },
});
