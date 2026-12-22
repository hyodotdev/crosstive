import { useState } from "react";

import { Crypto } from "@crosstive/crypto";
import { Passkeys, PasskeysError } from "@crosstive/passkeys";
import { Platform } from "react-native";

import { Button, Card, Label, Row, Screen } from "../ui";

// A server sends these options, and checks the answers. Here it is made up.
const challenge = () =>
  Array.from(new Uint8Array(Crypto.randomBytes(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
/** The website the passkey belongs to: the page itself in a browser. */
const website = Platform.OS === "web" ? undefined : "crosstive.hyo.dev";

const creation = (name: string) => ({
  rp: { name: "Crosstive", ...(website && { id: website }) },
  user: { id: challenge(), name, displayName: name },
  challenge: challenge(),
  pubKeyCredParams: [
    { type: "public-key", alg: -7 },
    { type: "public-key", alg: -257 },
  ],
  authenticatorSelection: {
    residentKey: "required",
    userVerification: "preferred",
  },
});

const request = () => ({
  challenge: challenge(),
  userVerification: "preferred",
  ...(website && { rpId: website }),
});

/** Creates a passkey, then signs in with it. */
export function PasskeyAccount() {
  const [passkey, setPasskey] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const run = async (ask: () => ReturnType<typeof Passkeys.get>) => {
    try {
      const answer = await ask();
      if (answer === null) return setMessage("You closed the sheet.");
      setPasskey((answer as { id: string }).id);
      setMessage(null);
    } catch (error) {
      if (!(error instanceof PasskeysError)) throw error;
      setMessage(
        error.code === "not-found"
          ? "There is no passkey on this device yet."
          : error.message,
      );
    }
  };

  return (
    <Screen>
      <Card>
        <Label kind="title">
          {passkey === null
            ? "Sign in without a password"
            : "You are signed in"}
        </Label>
        {passkey === null ? (
          <Label kind="muted">
            {Passkeys.supported()
              ? "Create a passkey first. The device keeps it, and asks for your face, finger, or screen lock."
              : "This device has no passkeys."}
          </Label>
        ) : (
          <Row label="Passkey" value={`${passkey.slice(0, 12)}…`} />
        )}
      </Card>
      <Button
        title="Create a passkey"
        onPress={() =>
          run(() => Passkeys.create(creation("jamie@example.com")))
        }
      />
      <Button
        quiet
        title="Sign in with a passkey"
        onPress={() => run(() => Passkeys.get(request()))}
      />
      {message !== null && <Label kind="muted">{message}</Label>}
    </Screen>
  );
}
