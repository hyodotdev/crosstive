import { useEffect, useState } from "react";
import { StyleSheet } from "react-native";

import { Application } from "@crosstive/application";
import { Device, DeviceError } from "@crosstive/device";

import { platform } from "../platform";
import { Button, Card, Label, Progress, Row, Screen, useColors } from "../ui";

function useBattery() {
  const [battery, setBattery] = useState(() => Device.battery());
  useEffect(() => {
    const subscription = Device.onBatteryChanged(setBattery);
    return () => subscription.remove();
  }, []);
  return battery;
}

function Battery() {
  const colors = useColors();
  const { level, charging } = useBattery();
  const color = charging
    ? colors.green
    : level !== null && level <= 0.2
      ? colors.red
      : colors.accent;
  return (
    <Card>
      <Label kind="title">Battery</Label>
      <Label kind="display" style={styles.level}>
        {level === null ? "Unknown" : `${Math.round(level * 100)}%`}
      </Label>
      <Progress value={level ?? 0} color={color} />
      <Label kind="muted">
        {level === null
          ? "This device does not report its battery."
          : `${charging ? "Charging. " : ""}Changes here as the battery does.`}
      </Label>
    </Card>
  );
}

function Biometrics() {
  const [presence, setPresence] = useState("Not asked yet");
  const confirm = async () => {
    try {
      const confirmed = await Device.authenticate("Confirm it is you");
      setPresence(confirmed ? "Confirmed" : "Declined");
    } catch (error) {
      if (!(error instanceof DeviceError)) {
        throw error;
      }
      setPresence(`Failed: ${error.code}`);
    }
  };
  return (
    <Card>
      <Label kind="title">Biometrics</Label>
      <Label>{presence}</Label>
      <Button icon="lock" title="Confirm it is you" onPress={confirm} />
    </Card>
  );
}

/** The device, the app on it, the battery as it changes, and a biometric prompt. */
export function DeviceInfo() {
  const system = Device.system();
  // Each is null on every other platform.
  const apiLevel = Device.sdkIntAndroid();
  const vendorId = Device.idfvIOS();
  return (
    <Screen>
      <Card>
        <Label kind="title">System</Label>
        <Row label="Model" value={Device.model()} />
        <Row label="Name" value={system.name} />
        <Row label="Version" value={system.version} />
        {apiLevel !== null && (
          <Row label="API level" value={String(apiLevel)} />
        )}
        {vendorId !== null && <Row label="Vendor ID" value={vendorId} />}
      </Card>
      <Card>
        <Label kind="title">This app</Label>
        <Row label="Identifier" value={Application.id()} />
        <Row label="Version" value={Application.version()} />
        <Row label="Build" value={Application.build()} />
      </Card>
      <Battery />
      {/* Browsers and Apple TV have no biometric prompt. */}
      {(platform === "ios" || platform === "android") && <Biometrics />}
    </Screen>
  );
}

const styles = StyleSheet.create({ level: { fontSize: 44 } });
