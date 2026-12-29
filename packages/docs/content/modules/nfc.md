---
title: Nfc
description: Reads and writes NFC tags held to the phone, and sends commands to cards. Implemented in Swift and Kotlin, and in TypeScript on the web.
generated: api nfc
---

```bash
npx crosstive add nfc
```

```ts
import { Nfc, NfcError } from "@crosstive/nfc";

export async function readTag() {
  try {
    const tag = await Nfc.read({
      messageIOS: "Hold the tag to the top of the phone",
      doneMessageIOS: "Got it",
    });
    if (!tag) return; // the user closed the sheet
    for (const { text, url } of tag.records) console.log(text ?? url);
  } catch (error) {
    if (error instanceof NfcError && error.code === "tag-lost")
      return readTag();
    throw error;
  }
}
```

## Setup

- **iOS** needs the capability to read tags and a text that tells the user why.
  Set both in `crosstive.json` and build the app again:

  ```json
  {
    "ios": {
      "entitlements": {
        "com.apple.developer.nfc.readersession.formats": ["TAG"]
      },
      "infoPlist": {
        "NFCReaderUsageDescription": "Hold a card to the phone to check in."
      }
    }
  }
  ```

  Apple gives the capability to paid developer accounts only.

- **Android** needs nothing from you, and asks the user nothing. The app stays
  visible in Google Play on devices without NFC.
- **The web** asks the user the first time. Only Chrome on Android has NFC, on
  `https://` pages.

## Can this device read tags?

```ts
const state = await Nfc.state(); // "on", "off", or "unavailable"
if (state === "off" && Platform.OS === "android") {
  Nfc.openSettingsAndroid();
}
```

An iPhone has no switch for NFC, so its state is `on` or `unavailable`. iPads
have no reader. `unavailable` is also what every simulator tells.

## Read a tag

`read` waits until the user holds a tag to the phone, and returns what is on it.
iOS shows its own sheet with your `messageIOS` meanwhile. Android and the web show
nothing: draw your own hint, with a button that calls `close`, which ends the wait
and returns `null`, as when the user closes the sheet. On Android it fails with `off` when
the user turns NFC off meanwhile.

```tsx
import { useEffect, useState } from "react";
import { Alert, Button, Text, View } from "react-native";
import { Nfc, NfcError } from "@crosstive/nfc";

export function CheckIn({ onCard }: { onCard: (id: string) => void }) {
  const [waiting, setWaiting] = useState(false);

  // Leaving the screen ends the wait.
  useEffect(() => () => void Nfc.close(), []);

  const start = async () => {
    setWaiting(true);
    try {
      const tag = await Nfc.read({ messageIOS: "Hold your card to the phone" });
      if (tag?.id) onCard(tag.id);
    } catch (error) {
      if (!(error instanceof NfcError)) throw error;
      Alert.alert(error.message);
    } finally {
      setWaiting(false);
    }
  };
  const stop = () => {
    Nfc.close();
  };

  if (!waiting) return <Button title="Check in" onPress={start} />;
  return (
    <View>
      <Text>Hold your card to the back of the phone.</Text>
      <Button title="Cancel" onPress={stop} />
    </View>
  );
}
```

A record is one of these:

| `kind`                                    | Filled in          |
| ----------------------------------------- | ------------------ |
| `text`                                    | `text`, `language` |
| `url`, also a link in a smart poster      | `url`              |
| A media type, such as `image/png`         | `data`             |
| A name of an app, such as `acme.com:seat` | `data`             |

`id` is the number that the maker gave the tag. It is easy to copy, so it
identifies a card but proves nothing.

## Write a tag

```ts
await Nfc.write([{ url: "https://example.com/table/12" }], {
  messageIOS: "Hold a new tag to the phone",
  doneMessageIOS: "Table 12 is ready",
});
```

The records take the place of what was on the tag. A phone that is held to it later
opens the first link by itself, without your app. A text or data of your own
goes in the same way:

```ts
await Nfc.write([
  { text: "Bonjour", language: "fr" },
  { kind: "example.com:seat", data: new Uint8Array([12, 4]).buffer },
]);
```

With `locks`, nobody can ever change the tag again, also not you. It cannot be
undone, so write tags that you hand out with it, and your own without.

An empty list fails with `invalid-input`, and leaves the tag as it is.

`too-large` means that the tag is too small, `read-only` that it is locked, and
`tag-lost` that it was taken away before the end; ask the user to hold it longer.

## Talk to a card

`open` keeps the connection to the tag, and `send` gives it commands in its own
language, such as the ISO 7816 commands (APDUs) of access cards:

```ts
if (Platform.OS === "web") return;
const card = await Nfc.open({
  messageIOS: "Hold your card to the phone",
  doneMessageIOS: "Keep holding it",
});
if (!card) return; // the user closed the sheet
try {
  const command = new Uint8Array([0x00, 0xa4, 0x04, 0x00, 0x00]);
  const answer = new Uint8Array(await Nfc.send(command));
  console.log(answer.slice(-2)); // [0x90, 0x00]: the card agreed
} finally {
  await Nfc.close({ messageIOS: "Done" });
}
```

`technologies` tells the languages. `send` uses the highest one, in the order of
this table:

| Technology          | Command                                                  |
| ------------------- | -------------------------------------------------------- |
| `iso7816`           | An APDU. The answer ends with its status                 |
| `mifare-ultralight` | A MIFARE command. Also NTAG                              |
| `mifare-classic`    | Android only, on phones with an NXP chip                 |
| `felica`            | A FeliCa command with its length first, as in the answer |
| `iso15693`          | Flags, command code, and parameters                      |

On iOS a card is found by the applications it may hold, and FeliCa by its systems.
List them under `ios.infoPlist`:
`com.apple.developer.nfc.readersession.iso7816.select-identifiers` and
`com.apple.developer.nfc.readersession.felica.systemcodes`. Apple does not let an
app read payment cards.

## Platform notes

- **iOS ends a wait after a minute** with `timed-out`, and a connection after 20
  seconds.
- **On Android the app must be on the screen.** While it waits, no other app opens
  for a tag. A tag that stays at the phone after the call does nothing more, so a link
  that you just wrote does not open. A `read` or `write` within 2 seconds finds it
  again; for a later one, the user takes it away and holds it to the phone once more.
- **The web** cannot tell whether a tag is locked or how much it holds, so
  `writable` is `true` and `capacity` is `null`. `write` returns no records there.
