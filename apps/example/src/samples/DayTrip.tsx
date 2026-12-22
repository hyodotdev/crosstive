import { useMemo, useRef, useState } from "react";
import { StyleSheet } from "react-native";

import {
  type MapPoint,
  Maps,
  MapsError,
  MapView,
  type MapViewHandle,
} from "@crosstive/maps";

import { pictureUri } from "../assetUri";
import { Button, Card, Label, Row, Screen, Toggle, useColors } from "../ui";

const icon = pictureUri(require("../../assets/icon.png"));

const stops = [
  {
    id: "palace",
    title: "Gyeongbokgung",
    latitude: 37.5796,
    longitude: 126.977,
  },
  {
    id: "village",
    title: "Bukchon Village",
    latitude: 37.5826,
    longitude: 126.9836,
  },
  { id: "street", title: "Insadong", latitude: 37.5744, longitude: 126.9849 },
  {
    id: "stream",
    title: "Cheonggyecheon",
    latitude: 37.5691,
    longitude: 126.9787,
  },
  {
    id: "tower",
    title: "N Seoul Tower",
    latitude: 37.5512,
    longitude: 126.9882,
  },
];

/** Bike stations in rows around the city hall. */
const bikes = Array.from({ length: 120 }, (_, index) => ({
  id: `bike-${index}`,
  latitude: 37.555 + Math.floor(index / 12) * 0.0035 + (index % 5) * 0.0006,
  longitude: 126.955 + (index % 12) * 0.0045 + (index % 7) * 0.0005,
  color: "#34c759",
}));

/** Plans a day in Seoul on a map: its stops, the way between them, and where to meet. */
export function DayTrip() {
  const colors = useColors();
  const map = useRef<MapViewHandle>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [meeting, setMeeting] = useState<MapPoint | null>(null);
  const [showsBikes, setShowsBikes] = useState(false);
  const [message, setMessage] = useState(
    "Tap a stop, or hold a finger on the map to choose where to meet.",
  );
  const stop = stops.find(({ id }) => id === chosen);

  const markers = useMemo(
    () => [
      ...stops,
      ...(showsBikes ? bikes : []),
      ...(meeting
        ? [
            {
              ...meeting,
              id: "meeting",
              title: "Meet here",
              imageUri: icon,
              imageWidth: 36,
              draggable: true,
            },
          ]
        : []),
    ],
    [meeting, showsBikes],
  );

  const goTo = async (place: MapPoint, name: string) => {
    try {
      const { latitude, longitude } = place;
      await Maps.openDirections({ latitude, longitude, name, by: "transit" });
    } catch (error) {
      if (!(error instanceof MapsError)) throw error;
      setMessage("This device has no app that shows the way.");
    }
  };

  return (
    <Screen>
      <MapView
        ref={map}
        style={styles.map}
        initialCamera={{ latitude: 37.567, longitude: 126.981, zoom: 13 }}
        markers={markers}
        groupsMarkers={showsBikes}
        lines={[{ id: "way", points: stops, color: colors.blue }]}
        circles={[
          {
            id: "park",
            latitude: 37.5512,
            longitude: 126.9882,
            radius: 700,
            color: "#34c75933",
            edgeColor: "#34c759",
          },
        ]}
        onMarkerPressed={({ id }) => setChosen(id)}
        onShapePressed={({ id }) => {
          setChosen(null);
          setMessage(id === "park" ? "Namsan Park" : "About 5 km on foot");
        }}
        onPressed={() => setChosen(null)}
        onLongPressed={setMeeting}
        onMarkerMoved={setMeeting}
        onFailed={(failure) => setMessage(failure.message)}
      />
      <Card>
        <Label kind="heading">{stop?.title ?? "A day in Seoul"}</Label>
        {!stop && <Label>{message}</Label>}
        {meeting && (
          <Row
            label="Meet at"
            value={`${meeting.latitude.toFixed(4)}, ${meeting.longitude.toFixed(4)}`}
          />
        )}
        <Toggle
          label="Bike stations"
          value={showsBikes}
          onChange={setShowsBikes}
        />
      </Card>
      {stop && (
        <Button
          icon="pin"
          title={`Go to ${stop.title}`}
          onPress={() => goTo(stop, stop.title)}
        />
      )}
      <Button
        quiet
        title="Show every stop"
        onPress={() => map.current?.showPoints(stops)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  map: { height: 380, borderRadius: 16 },
});
