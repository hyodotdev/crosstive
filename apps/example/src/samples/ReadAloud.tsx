import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";

import {
  Speech,
  SpeechError,
  type SpokenWord,
  type Voice,
} from "@crosstive/speech";

import { platform } from "../platform";
import {
  Button,
  Card,
  Field,
  Label,
  Screen,
  Segmented,
  soft,
  useColors,
} from "../ui";

const TEXT =
  "The sun is up, the water is calm, and the first boat leaves the harbor.";

/** The language to speak in, by the accent people know it by. */
const ACCENTS = {
  American: "en-US",
  British: "en-GB",
  Australian: "en-AU",
};
type Accent = keyof typeof ACCENTS;

const RATES = [0.5, 1, 1.5, 2];

/** The most voices the screen offers. */
const VOICES = 4;

const QUALITY: Voice["quality"][] = ["premium", "enhanced", "default"];

/** The best voices of a language. */
function voicesOf(voices: Voice[], tag: string): Voice[] {
  return voices
    .filter(({ language }) => language.toLowerCase() === tag.toLowerCase())
    .sort((a, b) => QUALITY.indexOf(a.quality) - QUALITY.indexOf(b.quality))
    .slice(0, VOICES);
}

/** What is being read: the text, and the id Speech gave it. */
interface Reading {
  id: string;
  text: string;
}

/** The text with the word being spoken marked. */
function Marked({ text, word }: { text: string; word: SpokenWord | null }) {
  const colors = useColors();
  if (word === null) {
    return <Label style={styles.reading}>{text}</Label>;
  }
  const end = word.start + word.length;
  return (
    <Label style={styles.reading}>
      {text.slice(0, word.start)}
      <Label
        color={colors.accent}
        style={[styles.reading, { backgroundColor: soft(colors.accent) }]}
      >
        {text.slice(word.start, end)}
      </Label>
      {text.slice(end)}
    </Label>
  );
}

/** Reads a text in one of the device's voices and marks each word. */
export function ReadAloud() {
  const colors = useColors();
  const [accent, setAccent] = useState<Accent>("American");
  const [text, setText] = useState(TEXT);
  const [voices, setVoices] = useState<Voice[] | null>(null);
  const [voice, setVoice] = useState<Voice | null>(null);
  const [rate, setRate] = useState(1);
  const [reading, setReading] = useState<Reading | null>(null);
  const [word, setWord] = useState<SpokenWord | null>(null);
  const [paused, setPaused] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    Speech.voices().then(setVoices);
    const ended = ({ id }: { id: string }) =>
      setReading((current) => (current?.id === id ? null : current));
    const subscriptions = [
      Speech.onWordReached(setWord),
      Speech.onFinished(ended),
      Speech.onStopped(ended),
      Speech.onFailed((failure) => {
        ended(failure);
        setMessage(failure.message);
      }),
    ];
    return () => {
      subscriptions.forEach((subscription) => subscription.remove());
      // Leaving the screen ends the reading.
      Speech.stop();
    };
  }, []);

  const choose = (next: Accent) => {
    setAccent(next);
    setVoice(null);
  };

  const read = async () => {
    setMessage(null);
    setPaused(false);
    try {
      const id = await Speech.speak(text, {
        rate,
        interrupt: true,
        language: ACCENTS[accent],
        voice: voice?.id,
      });
      setReading({ id, text });
    } catch (error) {
      if (!(error instanceof SpeechError)) {
        throw error;
      }
      setMessage(
        error.code === "unsupported-language"
          ? `This device has no ${accent} voice.`
          : `Nothing to hear: ${error.message}`,
      );
    }
  };

  const toggle = async () => {
    if (paused) {
      await Speech.resume();
    } else {
      await Speech.pause();
    }
    setPaused(!paused);
  };

  const offered = voicesOf(voices ?? [], ACCENTS[accent]);
  return (
    <Screen>
      <Segmented
        options={Object.keys(ACCENTS) as Accent[]}
        value={accent}
        onChange={choose}
      />
      <Card>
        {reading === null ? (
          <Field
            value={text}
            onChangeText={setText}
            placeholder="Something to read"
            multiline
            style={styles.input}
          />
        ) : (
          <Marked
            text={reading.text}
            word={word?.id === reading.id ? word : null}
          />
        )}
        {reading === null ? (
          <Button
            icon="speaker"
            title="Read aloud"
            onPress={read}
            disabled={text.trim() === ""}
          />
        ) : (
          <View style={styles.actions}>
            {/* Android's voices cannot hold their place. */}
            {platform !== "android" && (
              <Button
                quiet
                icon={paused ? "play" : "pause"}
                title={paused ? "Go on" : "Pause"}
                onPress={toggle}
                style={styles.action}
              />
            )}
            <Button
              icon="stop"
              title="Stop"
              onPress={() => Speech.stop()}
              style={styles.action}
            />
          </View>
        )}
        {message !== null && <Label kind="muted">{message}</Label>}
      </Card>
      <Card>
        <Label kind="title">Speed</Label>
        <Segmented
          options={RATES}
          value={rate}
          onChange={setRate}
          labelOf={(option) => `${option}×`}
        />
        <Label kind="title">Voice</Label>
        {offered.length === 0 ? (
          <Label kind="muted">
            {voices === null
              ? "Asking for the voices…"
              : `This device lists no ${accent} voice.`}
          </Label>
        ) : (
          <View style={styles.voices}>
            {offered.map((one) => {
              const selected = one.id === voice?.id;
              return (
                <Pressable
                  key={one.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => setVoice(selected ? null : one)}
                  style={[
                    styles.voice,
                    {
                      borderColor: selected ? colors.accent : colors.border,
                      backgroundColor: selected
                        ? soft(colors.accent)
                        : colors.background,
                    },
                  ]}
                >
                  <Label numberOfLines={1}>{one.name}</Label>
                  <Label kind="muted">{one.language}</Label>
                </Pressable>
              );
            })}
          </View>
        )}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  input: { minHeight: 110, textAlignVertical: "top" },
  reading: { fontSize: 20, lineHeight: 32 },
  actions: { flexDirection: "row", gap: 10 },
  action: { flex: 1 },
  voices: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  voice: {
    maxWidth: "100%",
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
});
