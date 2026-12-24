import { useState } from "react";

import { Composer, ComposerError } from "@crosstive/composer";
import { type Contact, Contacts, ContactsError } from "@crosstive/contacts";

import {
  Button,
  Card,
  Empty,
  Field,
  Label,
  Row,
  Screen,
  useColors,
} from "../ui";

/** Picks a friend and writes them, without reading the other contacts. */
export function Invite() {
  const colors = useColors();
  const [friend, setFriend] = useState<Contact | null>(null);
  const [text, setText] = useState("Dinner at our place on Friday?");
  const [message, setMessage] = useState<string | null>(null);

  const attempt = async (action: () => Promise<string | null>) => {
    try {
      setMessage(await action());
    } catch (error) {
      if (
        !(error instanceof ContactsError) &&
        !(error instanceof ComposerError)
      ) {
        throw error;
      }
      setMessage(
        error.code === "unavailable"
          ? "This device has no app or account to send it with."
          : error.message,
      );
    }
  };

  const choose = () =>
    attempt(async () => {
      // The system shows its own list, so this needs no permission.
      setFriend((await Contacts.pick()) ?? friend);
      return null;
    });

  const done = {
    sent: "Sent",
    saved: "Saved as a draft",
    cancelled: "Not sent",
    // Android does not tell what happened in the other app.
    unknown: "Back from the other app",
  };
  const write = (to: string) =>
    attempt(async () => done[await Composer.text({ to: [to], body: text })]);
  const mail = (to: string) =>
    attempt(
      async () =>
        done[
          await Composer.mail({
            to: [to],
            subject: "An invitation",
            body: text,
          })
        ],
    );

  const phone = friend?.phones[0]?.value;
  const email = friend?.emails[0]?.value;
  return (
    <Screen>
      {friend === null ? (
        <Empty icon="people" color={colors.teal} title="Invite a friend">
          You choose one contact, and the app sees no other.
        </Empty>
      ) : (
        <Card>
          <Label kind="heading">{friend.name}</Label>
          {phone !== undefined && <Row label="Phone" value={phone} />}
          {email !== undefined && <Row label="Email" value={email} />}
          <Field value={text} onChangeText={setText} multiline />
          {phone !== undefined && (
            <Button title="Send a text message" onPress={() => write(phone)} />
          )}
          {email !== undefined && (
            <Button quiet title="Send an email" onPress={() => mail(email)} />
          )}
          {phone === undefined && email === undefined && (
            <Label kind="muted">
              This contact has no number and no address you shared.
            </Label>
          )}
        </Card>
      )}
      <Button
        quiet={friend !== null}
        icon="person"
        title={friend === null ? "Choose a contact" : "Choose someone else"}
        onPress={choose}
      />
      {message !== null && <Label kind="muted">{message}</Label>}
    </Screen>
  );
}
