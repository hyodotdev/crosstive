import { useState } from "react";

import {
  MenuArea,
  Picker,
  SegmentedControl,
  Slider,
} from "@crosstive/controls";
import { StyleSheet, View } from "react-native";

import { Card, Label, Row, Screen } from "../ui";

const alignments = [
  { id: "left", title: "Left" },
  { id: "center", title: "Center" },
  { id: "right", title: "Right" },
];

const poems = [
  { id: "sea", title: "The Sea", text: "The tide returns what it was lent." },
  { id: "rain", title: "Rain", text: "It says one word a thousand times." },
  { id: "road", title: "The Road", text: "Every bend was once a guess." },
];

const papers = [
  { id: "white", title: "White", background: "#FFFFFF", color: "#1A1A1A" },
  { id: "cream", title: "Cream", background: "#F6EBD3", color: "#4A3B22" },
  { id: "night", title: "Night", background: "#15171F", color: "#D9DCE6" },
];

/** A reader whose page is set up with the system's own controls. */
export function Reader() {
  const [size, setSize] = useState(20);
  const [align, setAlign] = useState("left");
  const [poem, setPoem] = useState("sea");
  const [paperId, setPaperId] = useState("cream");
  const paper = papers.find(({ id }) => id === paperId);
  const text = poems.find(({ id }) => id === poem)?.text;

  return (
    <Screen>
      <View style={[styles.page, { backgroundColor: paper?.background }]}>
        <Label
          style={{
            color: paper?.color,
            fontSize: size,
            lineHeight: size * 1.5,
            textAlign: align as "left" | "center" | "right",
          }}
        >
          {text}
        </Label>
      </View>
      <Card>
        <Label kind="heading">Poem</Label>
        <Picker
          style={styles.picker}
          label="Poem"
          options={poems}
          selected={poem}
          onChanged={({ id }) => setPoem(id)}
        />
        <Label kind="heading">{`Text size ${size}`}</Label>
        <Slider
          style={styles.slider}
          label="Text size"
          value={size}
          minimum={14}
          maximum={32}
          step={2}
          onChanged={({ value }) => setSize(value)}
        />
        <Label kind="heading">Alignment</Label>
        <SegmentedControl
          style={styles.segments}
          options={alignments}
          selected={align}
          onChanged={({ id }) => setAlign(id)}
        />
        <View>
          <Row label="Paper" value={`${paper?.title} ▾`} />
          <MenuArea
            style={StyleSheet.absoluteFill}
            label="Paper"
            items={papers.map(({ id, title }) => ({
              id,
              title,
              checked: id === paperId,
            }))}
            onChosen={({ id }) => setPaperId(id)}
          />
        </View>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  page: { borderRadius: 16, padding: 24, minHeight: 180 },
  picker: { height: 44 },
  slider: { height: 40 },
  segments: { height: 36 },
});
