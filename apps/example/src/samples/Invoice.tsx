import { useState } from "react";
import { StyleSheet, View } from "react-native";

import { Composer, ComposerError } from "@crosstive/composer";
import { Print, PrintError } from "@crosstive/print";
import { Sharing, SharingError } from "@crosstive/sharing";

import { platform } from "../platform";
import {
  Button,
  Card,
  Field,
  IconButton,
  Label,
  Screen,
  useColors,
} from "../ui";

const PRICE = 12.5;

/** Text a person typed must not become HTML. */
const escape = (text: string) =>
  text.replace(/[&<>"]/g, (sign) => `&#${sign.charCodeAt(0)};`);

const invoice = (name: string, count: number) => `
  <style>
    body { font: 14px system-ui, sans-serif; color: #1d1b18 }
    h1 { color: #a83c0d }
    table { width: 100%; border-collapse: collapse; margin-top: 32px }
    td, th { padding: 10px 0; border-bottom: 1px solid #e4dfd6; text-align: left }
    td:last-child, th:last-child { text-align: right }
  </style>
  <h1>Invoice 1042</h1>
  <p>For ${escape(name)}</p>
  <table>
    <tr><th>What</th><th>Count</th><th>Price</th></tr>
    <tr><td>Hand-made cup</td><td>${count}</td><td>$${(count * PRICE).toFixed(2)}</td></tr>
  </table>`;

/** An invoice from HTML: print it, share it as a PDF, or email it. */
export function Invoice() {
  const colors = useColors();
  const [name, setName] = useState("Ada Lovelace");
  const [count, setCount] = useState(2);
  const [message, setMessage] = useState<string | null>(null);
  const html = invoice(name, count);

  const attempt = async (action: () => Promise<string | null>) => {
    try {
      setMessage(await action());
    } catch (error) {
      if (
        !(error instanceof PrintError) &&
        !(error instanceof SharingError) &&
        !(error instanceof ComposerError)
      ) {
        throw error;
      }
      setMessage(
        error.code === "unavailable"
          ? "This device cannot do that. Add an email account for email."
          : error.message,
      );
    }
  };

  const print = () =>
    attempt(async () => {
      const printed = await Print.html(html, { name: "Invoice 1042" });
      // A browser returns `null`: it does not tell.
      return printed === false ? "Not printed" : null;
    });
  const share = () =>
    attempt(async () => {
      const { uri } = await Print.pdf(html, { name: "Invoice 1042" });
      const { completed } = await Sharing.share({
        title: "Invoice 1042",
        files: [uri],
      });
      return completed ? "Shared" : null;
    });
  const mail = () =>
    attempt(async () => {
      const { uri } = await Print.pdf(html, { name: "Invoice 1042" });
      await Composer.mail({
        subject: "Invoice 1042",
        body: "The invoice is attached.",
        attachments: [uri],
      });
      return null;
    });

  return (
    <Screen>
      <Card>
        <Label kind="heading" color={colors.accent}>
          Invoice 1042
        </Label>
        <Field value={name} onChangeText={setName} placeholder="Name" />
        <View style={styles.line}>
          <Label style={styles.what}>{count} × Hand-made cup</Label>
          <Label kind="title">${(count * PRICE).toFixed(2)}</Label>
          <IconButton
            icon="plus"
            label="One more"
            color={colors.green}
            onPress={() => setCount(count + 1)}
          />
        </View>
      </Card>
      <Button icon="printer" title="Print" onPress={print} />
      {platform !== "web" && (
        <>
          <Button quiet icon="upload" title="Share as a PDF" onPress={share} />
          <Button quiet icon="note" title="Email the PDF" onPress={mail} />
        </>
      )}
      {message !== null && (
        <Label kind="muted" style={styles.centered}>
          {message}
        </Label>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center", gap: 12 },
  what: { flex: 1 },
  centered: { textAlign: "center" },
});
