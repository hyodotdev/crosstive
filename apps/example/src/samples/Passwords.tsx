import { useState } from "react";
import { StyleSheet } from "react-native";

import { Crypto, type DigestAlgorithm } from "@crosstive/crypto";

import {
  Button,
  Card,
  Field,
  Label,
  Progress,
  Screen,
  Segmented,
  useColors,
} from "../ui";

const LETTERS =
  "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*?";
const LENGTHS = [12, 16, 24, 32];
const ALGORITHMS: DigestAlgorithm[] = ["sha256", "sha384", "sha512"];

/** A password from the operating system's secure random source. */
function generate(length: number): string {
  // 256 is not a multiple of the alphabet, so bytes past the last full
  // multiple are dropped and the letters stay equally likely.
  const limit = 256 - (256 % LETTERS.length);
  let password = "";
  while (password.length < length) {
    for (const byte of new Uint8Array(Crypto.randomBytes(length * 2))) {
      if (byte < limit && password.length < length) {
        password += LETTERS[byte % LETTERS.length];
      }
    }
  }
  return password;
}

function hex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

/** A password with its digits and symbols in colors of their own. */
function Password({ text }: { text: string }) {
  const colors = useColors();
  return (
    <Label kind="mono" selectable style={styles.password}>
      {Array.from(text, (letter, index) => (
        <Label
          key={index}
          kind="mono"
          style={styles.password}
          color={
            /\d/.test(letter)
              ? colors.blue
              : /\W/.test(letter)
                ? colors.accent
                : colors.text
          }
        >
          {letter}
        </Label>
      ))}
    </Label>
  );
}

/** Generates passwords, hashes text, and encrypts a note with Crypto. */
export function Passwords() {
  const colors = useColors();
  const [length, setLength] = useState(16);
  const [password, setPassword] = useState(() => generate(16));
  const [text, setText] = useState("crosstive");
  const [algorithm, setAlgorithm] = useState<DigestAlgorithm>("sha256");
  const [note, setNote] = useState("Meet at noon");
  const [key] = useState(() => Crypto.randomBytes(32));
  const encrypted = Crypto.encrypt(key, note);
  const bits = Math.floor(length * Math.log2(LETTERS.length));

  return (
    <Screen>
      <Card>
        <Password text={password} />
        <Progress value={bits / 192} color={colors.green} />
        <Label kind="muted">{bits} bits of randomness</Label>
        <Segmented
          options={LENGTHS}
          value={length}
          onChange={(option) => {
            setLength(option);
            setPassword(generate(option));
          }}
        />
        <Button
          icon="refresh"
          title="Generate"
          onPress={() => setPassword(generate(length))}
        />
      </Card>
      <Card>
        <Label kind="title">Hash as you type</Label>
        <Field
          value={text}
          onChangeText={setText}
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel="Text to hash"
        />
        <Segmented
          options={ALGORITHMS}
          value={algorithm}
          onChange={setAlgorithm}
          labelOf={(option) => option.replace("sha", "SHA-")}
        />
        <Label kind="mono" selectable>
          {hex(Crypto.digest(algorithm, text))}
        </Label>
      </Card>
      <Card>
        <Label kind="title">Encrypt a note</Label>
        <Field
          value={note}
          onChangeText={setNote}
          accessibilityLabel="Note to encrypt"
        />
        <Label kind="mono">{hex(encrypted)}</Label>
        <Label kind="muted">Opened again with the key</Label>
        <Label>{Crypto.decryptText(key, encrypted)}</Label>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  password: { fontSize: 24, lineHeight: 34, letterSpacing: 1 },
});
