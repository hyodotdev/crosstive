import { Location } from "@crosstive/location";
import { Wifi } from "@crosstive/wifi";
import { useState } from "react";
import { Button, Card, Field, Label, Row, Screen } from "../ui";

/** Saves a Wi-Fi network from its name and password, as a café would offer it. */
export function GuestWifi() {
  const [name, setName] = useState("Tea House");
  const [password, setPassword] = useState("green-tea");
  const [current, setCurrent] = useState("");
  const [status, setStatus] = useState("");

  const save = async () => {
    try {
      const network = { name, ...(password ? { password } : {}) };
      setStatus(
        (await Wifi.save(network))
          ? "Saved. The phone connects when the network is near."
          : "You did not save it.",
      );
    } catch (error) {
      setStatus(error instanceof Error ? error.message : String(error));
    }
  };
  const look = async () => {
    // The name of a network tells where the phone is.
    await Location.requestPermission({ precise: true });
    const network = await Wifi.current();
    setCurrent(network?.name ?? "Unknown");
  };

  return (
    <Screen>
      <Card>
        <Label kind="title">Join our Wi-Fi</Label>
        <Field placeholder="Name" value={name} onChangeText={setName} />
        <Field
          placeholder="Password"
          value={password}
          onChangeText={setPassword}
        />
        <Button
          title="Save on this phone"
          disabled={!Wifi.canSave() || !name}
          onPress={save}
        />
        {!Wifi.canSave() && (
          <Label kind="muted">
            This needs an iPhone, not a simulator, or Android 11.
          </Label>
        )}
        {status !== "" && <Label kind="muted">{status}</Label>}
      </Card>
      <Card>
        <Label kind="title">Where am I?</Label>
        {current !== "" && <Row label="Network" value={current} />}
        <Button quiet title="Read the network's name" onPress={look} />
      </Card>
    </Screen>
  );
}
