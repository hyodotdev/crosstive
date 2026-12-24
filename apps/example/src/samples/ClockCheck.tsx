import { useState } from "react";

import { Sockets, SocketsError } from "@crosstive/sockets";

import { Button, Card, Label, Row, Screen, Segmented } from "../ui";

const SERVERS = ["time.apple.com", "time.google.com"] as const;
/** Time servers count from 1900, and JavaScript from 1970. */
const SECONDS_TO_1970 = 2_208_988_800;

/** Asks a time server how far the clock of this device is off, in milliseconds. */
async function clockError(host: string): Promise<number | null> {
  const { id } = await Sockets.openUdp();
  // A question over UDP may get lost, so nobody waits forever.
  const timer = setTimeout(() => Sockets.close(id), 3000);
  try {
    const question = new Uint8Array(48);
    question[0] = 0x1b;
    const asked = Date.now();
    await Sockets.send(id, question.buffer, host, 123);
    const answer = await Sockets.receive(id);
    if (answer === null) {
      return null;
    }
    const view = new DataView(answer.data);
    const server =
      (view.getUint32(40) - SECONDS_TO_1970) * 1000 +
      (view.getUint32(44) / 2 ** 32) * 1000;
    // The answer took half of the way there and back.
    return (asked + Date.now()) / 2 - server;
  } finally {
    clearTimeout(timer);
    await Sockets.close(id);
  }
}

const tell = (error: number) => {
  const seconds = Math.abs(error / 1000).toFixed(2);
  return seconds === "0.00"
    ? "Right on time"
    : `${seconds} s ${error > 0 ? "fast" : "slow"}`;
};

/** Compares the clock of the device with a time server, over UDP. */
export function ClockCheck() {
  const [server, setServer] = useState<(typeof SERVERS)[number]>(SERVERS[0]);
  const [result, setResult] = useState("Not asked yet");
  const [isAsking, setIsAsking] = useState(false);

  const ask = async () => {
    setIsAsking(true);
    try {
      const error = await clockError(server);
      setResult(error === null ? "No answer in 3 seconds" : tell(error));
    } catch (error) {
      if (!(error instanceof SocketsError)) {
        throw error;
      }
      setResult(error.message);
    } finally {
      setIsAsking(false);
    }
  };

  return (
    <Screen>
      <Card>
        <Label kind="title">Is this clock right?</Label>
        <Label kind="muted">
          A time server answers in one small message over UDP.
        </Label>
        <Segmented
          options={SERVERS}
          value={server}
          labelOf={(name) => (name === SERVERS[0] ? "Apple" : "Google")}
          onChange={setServer}
        />
        <Row label="This device" value={result} />
      </Card>
      <Button
        icon="clock"
        title={isAsking ? "Asking" : "Ask the server"}
        disabled={isAsking}
        onPress={ask}
      />
    </Screen>
  );
}
