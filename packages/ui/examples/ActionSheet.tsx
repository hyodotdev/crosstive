import { useState } from "react";
import { View } from "react-native";
import { Button, Typography, useUI } from "@crosstive/ui";

export default function PhotoActions() {
  const { actionSheet } = useUI();
  const [result, setResult] = useState("Nothing chosen yet");

  const open = () =>
    actionSheet.open({
      title: "Photo",
      message: "Taken today in Seoul",
      items: [
        { text: "Share", onPress: () => setResult("Shared") },
        { text: "Move to an album", disabled: true },
        {
          text: "Delete",
          destructive: true,
          onPress: () => setResult("Deleted"),
        },
      ],
      onCancel: () => setResult("Canceled"),
    });

  return (
    <View style={{ alignItems: "flex-start", gap: 12 }}>
      <Button onPress={open} text="Photo options" />
      <Typography.Body2>{result}</Typography.Body2>
    </View>
  );
}
