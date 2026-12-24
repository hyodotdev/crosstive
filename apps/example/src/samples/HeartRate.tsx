import { useEffect, useRef, useState } from "react";
import { Platform, StyleSheet, View } from "react-native";

import {
  Bluetooth,
  BluetoothError,
  type FoundDevice,
} from "@crosstive/bluetooth";

import {
  Button,
  Card,
  Chip,
  Empty,
  Label,
  Row,
  Screen,
  useColors,
} from "../ui";

/** The number that a heart rate sensor sends, which takes one byte or two. */
function beatsOf(bytes: ArrayBuffer): number {
  const view = new DataView(bytes);
  return view.getUint8(0) & 1 ? view.getUint16(1, true) : view.getUint8(1);
}

/** Finds Bluetooth devices nearby, shows what they offer, and follows a heart rate sensor. */
export function HeartRate() {
  const colors = useColors();
  const [searching, setSearching] = useState(false);
  const [devices, setDevices] = useState<FoundDevice[]>([]);
  const [connected, setConnected] = useState<string>();
  const [services, setServices] = useState<string[]>([]);
  const [battery, setBattery] = useState<number>();
  const [beats, setBeats] = useState<{ device: string; perMinute: number }>();
  const [message, setMessage] = useState<string>();
  const left = useRef(false);

  useEffect(() => {
    left.current = false;
    const listeners = [
      Bluetooth.onFound((device) =>
        setDevices((all) =>
          all.some(({ id }) => id === device.id)
            ? all.map((other) => (other.id === device.id ? device : other))
            : [...all, device],
        ),
      ),
      Bluetooth.onValueChanged(({ device, bytes }) =>
        setBeats({ device, perMinute: beatsOf(bytes) }),
      ),
      Bluetooth.onDisconnected(() => {
        setConnected(undefined);
        setMessage("The device is out of reach.");
      }),
    ];
    return () => {
      left.current = true;
      for (const listener of listeners) listener.remove();
      if (Platform.OS !== "web") Bluetooth.stopScan();
    };
  }, []);

  // The connection ends when the screen closes.
  useEffect(
    () => (connected ? () => void Bluetooth.disconnect(connected) : undefined),
    [connected],
  );

  /** Runs a step and shows why it failed. */
  const attempt = async (step: () => Promise<void>) => {
    setMessage(undefined);
    try {
      await step();
    } catch (error) {
      if (!(error instanceof BluetoothError)) throw error;
      if (error.code !== "cancelled") setMessage(error.message);
    }
  };

  const search = async () => {
    if (Platform.OS === "web") {
      const { id } = await Bluetooth.chooseWeb({
        optionalServices: ["180d", "180f"],
      });
      return connect(id);
    }
    if (searching) {
      setSearching(false);
      return Bluetooth.stopScan();
    }
    await Bluetooth.requestPermission();
    if (left.current) return;
    setDevices([]);
    await Bluetooth.startScan();
    setSearching(true);
  };

  const connect = async (device: string) => {
    setBeats(undefined);
    setBattery(undefined);
    const offered = await Bluetooth.connect(device);
    if (left.current) return Bluetooth.disconnect(device);
    setConnected(device);
    setServices(offered.map(({ id }) => id));
    if (offered.some(({ id }) => id === "180f")) {
      const level = await Bluetooth.read({
        device,
        service: "180f",
        value: "2a19",
      });
      setBattery(new Uint8Array(level)[0]);
    }
    if (offered.some(({ id }) => id === "180d")) {
      await Bluetooth.watch({ device, service: "180d", value: "2a37" });
    }
  };

  return (
    <Screen>
      <Button
        icon={searching ? "stop" : "refresh"}
        title={searching ? "Stop" : "Find devices"}
        onPress={() => attempt(search)}
      />
      {message && <Label kind="muted">{message}</Label>}
      {connected && (
        <Card style={styles.card}>
          <Label kind="display" color={colors.red}>
            {beats?.device === connected ? `${beats.perMinute} bpm` : "–"}
          </Label>
          <Row
            label="Battery"
            value={battery === undefined ? "Not told" : `${battery}%`}
          />
          <Row label="Services" value={services.join(", ") || "None"} />
          <Button
            quiet
            title="Disconnect"
            onPress={() => setConnected(undefined)}
          />
        </Card>
      )}
      {devices.length === 0 && !connected && (
        <Empty icon="wifi" color={colors.blue} title="No devices yet">
          Put a heart rate sensor on, or look what else is near.
        </Empty>
      )}
      {[...devices]
        .sort((a, b) => b.signal - a.signal)
        .map(({ id, name, signal, connectable }) => (
          <Card key={id} style={styles.device}>
            <View style={styles.name}>
              <Label kind="title">{name ?? "No name"}</Label>
              <Chip label={`${signal} dBm`} color={colors.blue} />
            </View>
            {connectable && (
              <Button
                quiet
                title="Connect"
                onPress={() => attempt(() => connect(id))}
              />
            )}
          </Card>
        ))}
    </Screen>
  );
}

const styles = StyleSheet.create({
  card: { gap: 12 },
  device: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  name: { flex: 1, gap: 6, alignItems: "flex-start" },
});
