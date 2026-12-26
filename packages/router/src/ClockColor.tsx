import type { ReactElement } from "react";
import { Platform, StyleSheet } from "react-native";
import { Screen, ScreenContainer } from "react-native-screens";

/**
 * Colors the clock on iOS for a dark or a light theme. A screen asks the ones
 * around it for the color, and without an answer iOS takes the look of the
 * device, which is wrong in an app that chose its own.
 */
export function ClockColor({
  dark,
  children,
}: {
  /** Without it the clock follows the device. */
  dark: boolean | undefined;
  children: ReactElement;
}): ReactElement {
  if (Platform.OS !== "ios" || Platform.isTV) return children;
  return (
    <ScreenContainer style={styles.fill}>
      <Screen
        activityState={2}
        statusBarStyle={
          dark === undefined ? undefined : dark ? "light" : "dark"
        }
        style={StyleSheet.absoluteFill}
      >
        {children}
      </Screen>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
