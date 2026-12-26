import { useState } from "react";
import { View } from "react-native";

import { SwitchToggle, Typography, useUI } from "@crosstive/ui";

export default function NotificationSettings() {
  const { snackbar } = useUI();
  const [weeklySummary, setWeeklySummary] = useState(true);

  const toggle = () => {
    const next = !weeklySummary;

    setWeeklySummary(next);
    snackbar.open({
      text: next ? "Weekly summary turned on" : "Weekly summary turned off",
      actionText: "Undo",
      onActionPress: () => setWeeklySummary(!next),
      timer: 5000,
    });
  };

  return (
    <View style={{ alignItems: "center", flexDirection: "row", gap: 12 }}>
      <SwitchToggle
        accessibilityLabel="Weekly summary"
        isOn={weeklySummary}
        onPress={toggle}
      />
      <Typography.Body2>Weekly summary</Typography.Body2>
    </View>
  );
}
