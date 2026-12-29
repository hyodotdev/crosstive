---
title: Composer
description: The system's screens for an email and a text message, filled in by the app and sent by the user, implemented in Swift and Kotlin.
generated: api composer
---

```bash
npx crosstive add composer
```

```ts
import { Composer } from "@crosstive/composer";
import { Platform } from "react-native";

const isPhone = Platform.OS !== "web" && !Platform.isTV;
if (isPhone && (await Composer.canSendMail())) {
  const result = await Composer.mail({
    to: ["support@example.com"],
    subject: "Order 1042",
    body: "Hello,",
  });
  // "sent", "saved", "cancelled", or "unknown"
}
```

## Setup

Nothing. The user sends the message, so the app needs no permission. On Android
the module adds two entries to the app's manifest: a query that lets it see mail
and message apps, and a read-only content provider for attachments that other
apps cannot open on their own.

## Email

Every field of `mail` is optional; the user can fill in the rest.

- **`to`, `cc`, `bcc`** are lists of addresses.
- **`body`** is plain text, or HTML with `html: true`. Many Android mail apps
  show only the text of the HTML, so do not put anything important in its
  styles.
- **`attachments`** are `file://` URIs, such as a photo from
  [ImagePicker](/modules/image-picker) or a PDF from [Print](/modules/print).

## Text message

```ts
await Composer.text({
  to: ["+15550100"],
  body: "I am at the door",
});
```

`attachments` works as in an email. The message app decides which files it
takes and how large they may be.

## What the user did

| Result      | iOS                                | Android                       |
| ----------- | ---------------------------------- | ----------------------------- |
| `sent`      | The user sent it, or it is queued  | Never                         |
| `saved`     | The user kept the email as a draft | Never                         |
| `cancelled` | The user closed it                 | Never                         |
| `unknown`   | Never                              | The user came back to the app |

Android opens another app and is not told what the user does there. Do not
write "Sent" after `unknown`.

## Send an invoice

Makes a PDF, attaches it, and says what happened:

This example also uses [Print](/modules/print).

```bash
npx crosstive add print
```

```tsx
import { Composer, ComposerError } from "@crosstive/composer";
import { Print } from "@crosstive/print";
import { Alert, Button, Platform } from "react-native";

export function SendInvoice({ html }: { html: string }) {
  if (Platform.OS === "web" || Platform.isTV) return null;
  const send = async () => {
    try {
      const invoice = await Print.pdf(html);
      const result = await Composer.mail({
        subject: "Your invoice",
        body: "The invoice is attached.",
        attachments: [invoice.uri],
      });
      if (result === "sent") Alert.alert("Invoice sent");
    } catch (error) {
      if (error instanceof ComposerError && error.code === "unavailable") {
        Alert.alert("No email", "Add an email account to this device first.");
      } else {
        Alert.alert("Could not write the email", String(error));
      }
    }
  };
  return <Button title="Email the invoice" onPress={send} />;
}
```

## Errors

`mail` and `text` reject with a `ComposerError`.

| Code            | When                                                                                                 |
| --------------- | ---------------------------------------------------------------------------------------------------- |
| `unavailable`   | No app can write it: no mail account on iOS, no mail app on Android, or a device that sends no texts |
| `busy`          | Another message is open, the app is in the background, or another screen is still closing            |
| `invalid-input` | An attachment is not a `file://` URI, or iOS cannot send its kind of file; `message` says which one  |
| `unreadable`    | An attachment is missing, is a folder, or cannot be read; `message` says which one                   |
| `failed`        | The system reported a failure; `message` says what it reported                                       |

## Platform notes

- **iOS** answers `canSendMail` with `false` until the user has added an account
  to the Mail app, even when another mail app is installed. The simulator sends
  neither email nor texts.
- **Android** opens the user's mail or message app. It asks which one when there
  are several and none is the default. An email whose `body` is plain text and
  that has no attachments opens in every mail app.
- **On Android the attachments are copied** to the app's cache directory, and the
  other app reads the copies. The next message removes them.
- **`canSendText` is `false` on a tablet without a phone**, and on an iPad that
  has no iMessage account.
- **Apple TV and the web** have no such screen: every member rejects with
  `unavailable`. On the web a `mailto:` link does the same for an email.
