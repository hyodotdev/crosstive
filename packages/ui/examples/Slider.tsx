import { useState } from "react";
import { View } from "react-native";

import { Slider, Typography } from "@crosstive/ui";

export default function VolumeSetting() {
  const [volume, setVolume] = useState(40);

  return (
    <View>
      <Typography.Body2>Volume: {volume}%</Typography.Body2>
      <Slider
        accessibilityLabel="Volume"
        formatValue={(value) => `${value} percent`}
        maximumValue={100}
        onValueChange={setVolume}
        step={1}
        value={volume}
      />
    </View>
  );
}
