import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";

import { Calls, CallsError, type ActiveCall } from "@crosstive/calls";
import { Crypto } from "@crosstive/crypto";

import { Button, Card, Empty, Label, Screen, useColors } from "../ui";

const FRIEND = { name: "Mina", handle: "mina@example.com" };

const STATES = {
  ringing: "Rings",
  dialing: "Calling…",
  connected: "Connected",
  "on-hold": "On hold",
};

/** A friend calls, and the phone rings as for any other call. */
export function CallFromFriend() {
  const colors = useColors();
  const [calls, setCalls] = useState<ActiveCall[]>([]);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const refresh = () => void Calls.active().then(setCalls);
    refresh();
    const events = [
      Calls.onAnswered(refresh),
      Calls.onEnded(refresh),
      Calls.onMuteChanged(refresh),
      Calls.onHoldChanged(refresh),
    ];
    return () => events.forEach((event) => event.remove());
  }, []);

  /** Does it, and shows how the calls are then. */
  const change = async (work: () => Promise<void>) => {
    setMessage("");
    try {
      await work();
    } catch (error) {
      if (!(error instanceof CallsError)) throw error;
      setMessage(error.message);
    }
    setCalls(await Calls.active());
  };

  // A real app does this when its server's push message arrives.
  const ring = () =>
    change(() => Calls.showIncoming({ id: Crypto.randomUuid(), ...FRIEND }));

  const dial = () =>
    change(async () => {
      const id = Crypto.randomUuid();
      await Calls.startOutgoing({ id, ...FRIEND });
      setCalls(await Calls.active());
      // A real app connects its sound here.
      await new Promise<void>((done) => setTimeout(done, 2000));
      await Calls.setConnected(id);
    });

  return (
    <Screen>
      {calls.length === 0 && (
        <Empty icon="phone" color={colors.green} title="No call">
          Nobody is on the line. This sample has no sound.
        </Empty>
      )}
      {calls.map(({ id, state, muted }) => (
        <Card key={id}>
          <Label kind="title">{FRIEND.name}</Label>
          <Label kind="muted">{STATES[state]}</Label>
          <View style={styles.buttons}>
            {state === "ringing" ? (
              <Button
                icon="phone"
                title="Answer"
                onPress={() => change(() => Calls.answer(id))}
              />
            ) : (
              <Button
                quiet
                title={muted ? "Speak again" : "Mute"}
                onPress={() => change(() => Calls.setMuted(id, !muted))}
              />
            )}
            <Button
              quiet
              title={state === "ringing" ? "Decline" : "Hang up"}
              onPress={() => change(() => Calls.end(id))}
            />
          </View>
        </Card>
      ))}
      {message !== "" && <Label kind="muted">{message}</Label>}
      <Button icon="phone" title="Let Mina call me" onPress={ring} />
      <Button quiet title="Call Mina" onPress={dial} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  buttons: { gap: 8, marginTop: 12 },
});
