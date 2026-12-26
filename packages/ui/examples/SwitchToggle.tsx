import { useState } from "react";
import { View } from "react-native";

import { SwitchToggle, Typography } from "@crosstive/ui";

export default function NotificationSetting() {
  const [enabled, setEnabled] = useState(true);

  return (
    <View
      style={{
        alignItems: "center",
        flexDirection: "row",
        justifyContent: "space-between",
      }}
    >
      <Typography.Body2>Push notifications</Typography.Body2>
      <SwitchToggle
        accessibilityLabel="Push notifications"
        isOn={enabled}
        onPress={() => setEnabled((value) => !value)}
      />
    </View>
  );
}
