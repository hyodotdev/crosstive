import { useState } from "react";

import {
  type Address,
  Location,
  LocationError,
  type Position,
} from "@crosstive/location";

import { platform } from "../platform";
import { Button, Card, Empty, Label, Row, Screen, useColors } from "../ui";

/** Finds the device, then looks up the address there. */
export function Place() {
  const colors = useColors();
  const [position, setPosition] = useState<Position | null>(null);
  const [address, setAddress] = useState<Address | null>(null);
  const [searching, setSearching] = useState(false);
  const [message, setMessage] = useState(
    "The app asks for your location when you tap the button.",
  );

  const find = async () => {
    if ((await Location.requestPermission()) === "denied") {
      setMessage("Allow the location in Settings to find this device.");
      return;
    }
    setSearching(true);
    try {
      const found = await Location.current();
      setPosition(found);
      // Browsers have no address lookup.
      if (platform !== "web") {
        setAddress(await Location.address(found.latitude, found.longitude));
      }
    } catch (error) {
      if (!(error instanceof LocationError)) {
        throw error;
      }
      setMessage(`Not found: ${error.code}`);
    } finally {
      setSearching(false);
    }
  };

  return (
    <Screen>
      {position === null ? (
        <Empty icon="pin" color={colors.blue} title="Where is this device?">
          {message}
        </Empty>
      ) : (
        <Card>
          <Label kind="heading">
            {address?.city ?? address?.region ?? "Found you"}
          </Label>
          {address?.street && <Row label="Street" value={address.street} />}
          {address?.postalCode && (
            <Row label="Postal code" value={address.postalCode} />
          )}
          {address?.countryCode && (
            <Row label="Country" value={address.countryCode} />
          )}
          <Row label="Latitude" value={position.latitude.toFixed(5)} />
          <Row label="Longitude" value={position.longitude.toFixed(5)} />
          <Row label="Accuracy" value={`${Math.round(position.accuracy)} m`} />
        </Card>
      )}
      <Button
        icon="pin"
        title={searching ? "Looking…" : "Find this device"}
        onPress={find}
        disabled={searching}
      />
    </Screen>
  );
}
