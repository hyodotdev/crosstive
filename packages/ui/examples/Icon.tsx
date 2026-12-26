import { View } from "react-native";

import { Icon, Typography, useUI } from "@crosstive/ui";

export default function DeliveryStatus() {
  const { theme } = useUI();

  return (
    <View style={{ gap: 12 }}>
      <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
        <Icon color={theme.role.success} name="CheckCircleFill" size="small" />
        <Typography.Body2>Packed on Tuesday</Typography.Body2>
      </View>
      <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
        <Icon name="Truck" size="small" />
        <Typography.Body2>Out for delivery</Typography.Body2>
      </View>
      <View style={{ alignItems: "center", flexDirection: "row", gap: 8 }}>
        <Icon color={theme.text.disabled} name="House" size="small" />
        <Typography.Body2>Arrives on Thursday</Typography.Body2>
      </View>
    </View>
  );
}
