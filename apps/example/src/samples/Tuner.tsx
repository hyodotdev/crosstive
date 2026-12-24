import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

import { Audio, AudioError } from "@crosstive/audio";

import { Button, Card, Label, Screen, useColors } from "../ui";

const NAMES = "C C♯ D D♯ E F F♯ G G♯ A A♯ B".split(" ");

/** Pitch of a tenth of a second in Hz, or `null` for noise: the shift at which the sound repeats. */
function pitchOf(samples: Int16Array, rate: number): number | null {
  const size = samples.length / 2;
  const likeness = (shift: number) => {
    let product = 0;
    let power = 0;
    for (let index = 0; index < size; index++) {
      const a = samples[index];
      const b = samples[index + shift];
      product += a * b;
      power += (a * a + b * b) / 2;
    }
    return power === 0 ? 0 : product / power;
  };
  // From 60 Hz to 1,000 Hz. The first strong peak is the note; later ones are its octaves below.
  const shortest = Math.floor(rate / 1000);
  const longest = Math.min(Math.floor(rate / 60), size - 1);
  const all = Array.from({ length: longest + 2 }, (_, shift) =>
    shift < shortest - 1 ? 0 : likeness(shift),
  );
  for (let shift = shortest; shift <= longest; shift++) {
    const [before, here, after] = all.slice(shift - 1, shift + 2);
    if (here > 0.9 && here >= before && here > after) {
      // The peak lies between two samples.
      const offset = (before - after) / (2 * (before - 2 * here + after));
      return rate / (shift + offset);
    }
  }
  return null;
}

interface Note {
  name: string;
  hertz: number;
  /** Hundredths of a half step above or below the note. */
  cents: number;
}

function noteOf(hertz: number): Note {
  const exact = 69 + 12 * Math.log2(hertz / 440);
  const note = Math.round(exact);
  return {
    name: `${NAMES[note % 12]}${Math.floor(note / 12) - 1}`,
    hertz,
    cents: Math.round((exact - note) * 100),
  };
}

/** Listens to the microphone and tells which note it hears. */
export function Tuner() {
  const colors = useColors();
  const [listening, setListening] = useState(false);
  const [note, setNote] = useState<Note>();
  const [message, setMessage] = useState("Play a string, or sing.");

  useEffect(() => {
    const heard = Audio.onHeard(({ samples, sampleRate, level }) => {
      const hertz =
        level > 0.01 ? pitchOf(new Int16Array(samples), sampleRate) : null;
      if (hertz !== null) setNote(noteOf(hertz));
    });
    const interrupted = Audio.onListeningInterrupted(() => {
      setListening(false);
      setMessage("Something else took the microphone.");
    });
    return () => {
      heard.remove();
      interrupted.remove();
      Audio.stopListening();
    };
  }, []);

  const toggle = async () => {
    if (listening) {
      await Audio.stopListening();
      return setListening(false);
    }
    if ((await Audio.requestRecordingPermission()) === "denied")
      return setMessage("Allow the microphone in Settings to tune.");
    try {
      await Audio.startListening({ sampleRate: 16000 });
      setListening(true);
    } catch (error) {
      if (!(error instanceof AudioError)) throw error;
      setMessage(`The microphone did not start: ${error.code}`);
    }
  };

  const inTune = note !== undefined && Math.abs(note.cents) <= 5;
  const color = inTune ? colors.green : colors.accent;
  return (
    <Screen>
      <Card style={styles.dial}>
        <Label kind="display" style={[styles.note, { color }]}>
          {note?.name ?? "–"}
        </Label>
        <View style={[styles.scale, { backgroundColor: colors.border }]}>
          <View
            style={[
              styles.needle,
              { backgroundColor: color, left: `${50 + (note?.cents ?? 0)}%` },
            ]}
          />
        </View>
        <Label kind="muted">
          {note === undefined
            ? message
            : `${note.hertz.toFixed(1)} Hz, ${
                inTune
                  ? "in tune"
                  : `${Math.abs(note.cents)} cents ${note.cents > 0 ? "high" : "low"}`
              }`}
        </Label>
      </Card>
      <Button
        icon={listening ? "stop" : "microphone"}
        title={listening ? "Stop" : "Listen"}
        onPress={toggle}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  dial: { alignItems: "center", gap: 20, paddingVertical: 32 },
  note: { fontSize: 84, lineHeight: 96, fontWeight: "700" },
  scale: { alignSelf: "stretch", height: 6, borderRadius: 3 },
  needle: {
    position: "absolute",
    top: -9,
    width: 6,
    height: 24,
    marginLeft: -3,
    borderRadius: 3,
  },
});
