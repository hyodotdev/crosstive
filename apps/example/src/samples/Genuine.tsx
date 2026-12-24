import { useState } from "react";

import { AppIntegrity, AppIntegrityError } from "@crosstive/app-integrity";

import { platform } from "../platform";
import { Button, Card, Label, Row, Screen } from "../ui";

type Proof = { what: string; size: string; signature: string };

// Your server makes a new one for each device. It is fixed here to need none.
const challenge = "a-random-value-from-your-server";
const request = JSON.stringify({ transfer: 25, to: "Ada" });

/** Apple confirms a key of this app, and the key signs a request. */
async function proveOnIOS(): Promise<Proof> {
  const keyId = await AppIntegrity.createKeyIOS();
  const attestation = await AppIntegrity.attestKeyIOS(keyId, challenge);
  return {
    what: "Attestation",
    size: `${attestation.length} characters`,
    signature: await AppIntegrity.signIOS(keyId, request),
  };
}

/** The device's secure hardware vouches for a key, and the key signs a request. */
async function proveOnAndroid(): Promise<Proof> {
  const certificates = await AppIntegrity.createKeyAndroid("demo", challenge);
  return {
    what: "Certificates",
    size: String(certificates.length),
    signature: await AppIntegrity.signAndroid("demo", request),
  };
}

/** Makes what a server needs to tell this app from a copy or a script. */
export function Genuine() {
  const [proof, setProof] = useState<Proof | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const prove = async () => {
    setMessage(null);
    try {
      setProof(await (platform === "ios" ? proveOnIOS() : proveOnAndroid()));
    } catch (error) {
      if (!(error instanceof AppIntegrityError)) throw error;
      setMessage(
        error.code === "unsupported"
          ? "A simulator cannot prove anything. Try it on a device."
          : error.message,
      );
    }
  };

  return (
    <Screen>
      <Card>
        <Label kind="title">A request to protect</Label>
        <Label kind="mono">{request}</Label>
        <Button icon="shield" title="Sign it" onPress={prove} />
      </Card>
      {proof !== null && (
        <Card>
          <Label kind="title">What the server gets</Label>
          <Row label={proof.what} value={proof.size} />
          <Label kind="mono">{proof.signature}</Label>
        </Card>
      )}
      {message !== null && <Label kind="muted">{message}</Label>}
    </Screen>
  );
}
