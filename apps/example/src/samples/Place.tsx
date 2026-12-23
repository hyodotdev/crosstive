import { useEffect, useState } from "react";

import {
  type Address,
  Location,
  LocationError,
  type Position,
} from "@crosstive/location";

import { platform } from "../platform";
import { Button, Card, Empty, Label, Row, Screen, useColors } from "../ui";

const winds = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

const direction = (degrees: number) =>
  `${Math.round(degrees)}° ${winds[Math.round(degrees / 45) % 8]}`;

/** Finds the device and the address there, then follows it. */
export function Place() {
  const colors = useColors();
  const [position, setPosition] = useState<Position | null>(null);
  const [address, setAddress] = useState<Address | null>(null);
  const [heading, setHeading] = useState<number | null>(null);
  const [searching, setSearching] = useState(false);
  const [following, setFollowing] = useState(false);
  const [message, setMessage] = useState(
    "The app asks for your location when you tap the button.",
  );

  useEffect(() => {
    if (!following || platform === "tvos") return;
    const moved = Location.onMoved(setPosition);
    const lost = Location.onLost((loss) => {
      setFollowing(false);
      setMessage(loss.message);
    });
    // Browsers have no compass.
    const turned =
      platform === "web"
        ? null
        : Location.onTurned((to) => setHeading(to.geographic ?? to.magnetic));
    return () => {
      moved.remove();
      lost.remove();
      turned?.remove();
      Location.unwatch();
    };
  }, [following]);

  const run = async (action: () => Promise<void>) => {
    try {
      await action();
    } catch (error) {
      if (!(error instanceof LocationError)) {
        throw error;
      }
      setMessage(`Not found: ${error.code}`);
    }
  };

  const find = () =>
    run(async () => {
      if ((await Location.requestPermission({ precise: true })) === "denied") {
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
      } finally {
        setSearching(false);
      }
    });

  const follow = () =>
    run(async () => {
      setFollowing(true);
      try {
        await Location.watch({ accuracy: "high" });
      } catch (error) {
        setFollowing(false);
        throw error;
      }
    });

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
          {position.altitude !== null && (
            <Row
              label="Altitude"
              value={`${Math.round(position.altitude)} m`}
            />
          )}
          {position.speed !== null && (
            <Row
              label="Speed"
              value={`${Math.round(position.speed * 3.6)} km/h`}
            />
          )}
          {following && heading !== null && (
            <Row label="Facing" value={direction(heading)} />
          )}
        </Card>
      )}
      <Button
        icon="pin"
        title={searching ? "Looking…" : "Find this device"}
        onPress={find}
        disabled={searching}
      />
      {position !== null && platform !== "tvos" && (
        <Button
          quiet
          title={following ? "Stop following" : "Follow it"}
          onPress={following ? () => setFollowing(false) : follow}
        />
      )}
    </Screen>
  );
}
