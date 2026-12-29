import { useRef, useState } from "react";
import { StyleSheet } from "react-native";

import {
  Translator,
  TranslatorError,
  type TranslatorErrorCode,
} from "@crosstive/translator";

import { platform } from "../platform";
import { Button, Card, Field, Label, Screen, Segmented } from "../ui";

const LANGUAGES = {
  ko: "Korean",
  ja: "Japanese",
  es: "Spanish",
  en: "English",
};

type Language = keyof typeof LANGUAGES;

const messages: Partial<Record<TranslatorErrorCode, string>> = {
  "unknown-language": "Write a little more, so that its language can be told.",
  "unsupported-language": "These two languages cannot be translated here.",
  "not-downloaded": "The language is not on this device yet. Try again online.",
  unavailable: "This device or browser has no translator.",
};

/** Translates what the user writes and tells its language. */
export function Phrasebook() {
  const [text, setText] = useState("Where is the harbor?");
  const [to, setTo] = useState<Language>("ko");
  const [answer, setAnswer] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const newest = useRef(0);

  /** What was translated before no longer fits what the user wrote or chose. */
  const change = (apply: () => void) => {
    newest.current += 1;
    apply();
    setAnswer(null);
    setNote(null);
  };

  const translate = async () => {
    const call = ++newest.current;
    setAnswer(null);
    // The first time, the language is downloaded.
    setNote("Translating…");
    try {
      const [guess] = await Translator.identify(text);
      const translated = await Translator.translate(text, {
        from: guess?.language,
        to,
      });
      if (call !== newest.current) return;
      setAnswer(translated);
      setNote(guess === undefined ? null : `Written in “${guess.language}”`);
    } catch (error) {
      if (!(error instanceof TranslatorError)) {
        throw error;
      }
      if (call !== newest.current) return;
      setNote(messages[error.code] ?? error.message);
    }
  };

  return (
    <Screen>
      <Field
        multiline
        value={text}
        onChangeText={(next) => change(() => setText(next))}
      />
      <Segmented
        options={Object.keys(LANGUAGES) as Language[]}
        labelOf={(language) => LANGUAGES[language]}
        value={to}
        onChange={(next) => change(() => setTo(next))}
      />
      <Button
        icon="globe"
        title="Translate"
        disabled={text.trim() === ""}
        onPress={translate}
      />
      {answer !== null && (
        <Card>
          <Label kind="heading" selectable>
            {answer}
          </Label>
          {platform === "android" && (
            <Label kind="muted">Translated by Google</Label>
          )}
        </Card>
      )}
      {note !== null && (
        <Label kind="muted" style={styles.centered}>
          {note}
        </Label>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({ centered: { textAlign: "center" } });
