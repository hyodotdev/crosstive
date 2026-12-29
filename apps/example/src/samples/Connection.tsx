import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

import {
  type CellularNetwork,
  Network,
  type NetworkKind,
  type NetworkState,
} from "@crosstive/network";

import { platform } from "../platform";
import { Card, Empty, IconTile, Label, Row, Screen, useColors } from "../ui";

const NAMES: Record<NetworkKind, string> = {
  none: "Offline",
  wifi: "Wi-Fi",
  cellular: "Mobile network",
  ethernet: "Cable",
  vpn: "VPN",
  other: "Online",
};

const GENERATIONS = { second: "2G", third: "3G", fourth: "4G", fifth: "5G" };

/** "SKTelecom 5G", as far as the system tells. */
const mobileName = ({ carrierAndroid, generation }: CellularNetwork) =>
  [carrierAndroid, generation && GENERATIONS[generation]]
    .filter(Boolean)
    .join(" ") || "Connected";

/** A system that does not know answers `null`. */
const answer = (value: boolean | null) =>
  value === null ? "Unknown" : value ? "Yes" : "No";

/** Wi-Fi connects first and reaches the internet a moment later. */
const describe = ({ kind, internetReachable, connected }: NetworkState) =>
  connected && internetReachable === false
    ? `${NAMES[kind]}, no internet yet`
    : NAMES[kind];

interface Change {
  at: number;
  state: NetworkState;
}

/** How the device is online, and each change since the screen opened. */
export function Connection() {
  const colors = useColors();
  const [state, setState] = useState<NetworkState | null>(null);
  const [address, setAddress] = useState<string | null>(null);
  const [mobile, setMobile] = useState<CellularNetwork | null>(null);
  const [changes, setChanges] = useState<Change[]>([]);

  useEffect(() => {
    Network.state().then(setState);
    const changed = Network.onChanged((next) => {
      setState(next);
      setChanges((all) => [{ at: Date.now(), state: next }, ...all]);
    });
    return () => changed.remove();
  }, []);

  useEffect(() => {
    // A browser does not tell the address.
    if (platform !== "web") {
      Network.ipAddress().then(setAddress);
    }
    if (platform === "ios" || platform === "android") {
      Network.cellular().then(setMobile);
    }
  }, [state]);

  const colorOf = ({ connected }: NetworkState) =>
    connected ? colors.green : colors.red;

  return (
    <Screen>
      {state !== null && (
        <Card>
          <View style={styles.status}>
            <IconTile name="wifi" color={colorOf(state)} />
            <Label kind="heading">{NAMES[state.kind]}</Label>
          </View>
          <Row
            label="Reaches the internet"
            value={answer(state.internetReachable)}
          />
          <Row label="Costs or is limited" value={answer(state.expensive)} />
          <Row label="Saving data" value={answer(state.constrained)} />
          {address !== null && <Row label="Address" value={address} />}
          {mobile !== null && (
            <Row label="Mobile network" value={mobileName(mobile)} />
          )}
        </Card>
      )}
      {changes.length === 0 ? (
        <Empty icon="refresh" color={colors.teal} title="No change yet">
          Turn off the network, and it shows here at once.
        </Empty>
      ) : (
        <Card>
          <Label kind="title">What changed</Label>
          {changes.map(({ at, state: then }, index) => (
            <View key={changes.length - index} style={styles.change}>
              <View style={[styles.dot, { backgroundColor: colorOf(then) }]} />
              <Label style={styles.name}>{describe(then)}</Label>
              <Label kind="muted">{new Date(at).toLocaleTimeString()}</Label>
            </View>
          ))}
        </Card>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  status: { flexDirection: "row", alignItems: "center", gap: 14 },
  change: { flexDirection: "row", alignItems: "center", gap: 10 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  name: { flex: 1 },
});
