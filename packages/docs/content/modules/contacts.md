---
title: Contacts
description: Pick a contact without a permission, and read, add, and change the device's contacts, in Swift and Kotlin.
generated: api contacts
---

```bash
npx crosstive add contacts
```

```ts
import { Contacts } from "@crosstive/contacts";

// The system's own list. It needs no permission.
const chosen = await Contacts.pick();
if (chosen) {
  console.log(chosen.name, chosen.phones[0]?.value);
}
```

## Setup

- **iOS** requires `NSContactsUsageDescription`, the text the system shows when
  the app asks for the contacts. The build needs it even when you only call
  `pick` or `showNew`.
- **Android** needs nothing from you: the build adds the permissions to
  read and change the contacts.

```json
{
  "ios": {
    "infoPlist": {
      "NSContactsUsageDescription": "Find the friends you want to invite."
    }
  }
}
```

Put this in `crosstive.json` and build the app again. In an app you maintain by
hand, `npx crosstive doctor` names what to add.

## Do you need the permission?

| You want to                           | Call                                                | Permission |
| ------------------------------------- | --------------------------------------------------- | ---------- |
| Let the user choose one contact       | `pick()`                                            | No         |
| Let the user save a new contact       | `showNew(contact)`                                  | No         |
| Show or search the contacts yourself  | `list(query)`, `find(id)`, `image(id)`              | Yes        |
| Change contacts without a system page | `add(contact)`, `update(id, contact)`, `remove(id)` | Yes        |

## A list with search

```tsx
import { Contacts, ContactsError, type Contact } from "@crosstive/contacts";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button, FlatList, Text, TextInput } from "react-native";

export function ContactList() {
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [name, setName] = useState("");
  const [message, setMessage] = useState<string | null>(null);

  const newest = useRef(0);

  const load = useCallback(async () => {
    const call = ++newest.current;
    try {
      const found = await Contacts.list({ name });
      if (call !== newest.current) return; // a later search is on its way
      setContacts(found);
      setMessage(null);
    } catch (error) {
      if (!(error instanceof ContactsError)) throw error;
      if (call !== newest.current) return;
      setMessage(
        error.code === "permission-denied"
          ? "Allow the contacts to see them here."
          : error.message,
      );
    }
  }, [name]);

  useEffect(() => {
    void load();
    // Another app, or a sync, changed the contacts.
    const changes = Contacts.onChanged(() => void load());
    return () => changes.remove();
  }, [load]);

  const allow = async () => {
    const access = await Contacts.requestPermission();
    if (access === "granted" || access === "limited") await load();
    else setMessage("You can allow the contacts in the settings.");
  };

  return (
    <>
      <TextInput
        placeholder="Name"
        returnKeyType="search"
        onSubmitEditing={(event) => setName(event.nativeEvent.text)}
      />
      {message && <Text>{message}</Text>}
      {message && <Button title="Allow contacts" onPress={allow} />}
      <FlatList
        data={contacts}
        keyExtractor={(contact) => contact.id}
        renderItem={({ item }) => (
          <Text>
            {item.name} {item.phones[0]?.value}
          </Text>
        )}
      />
    </>
  );
}
```

Contacts are on iOS and Android only. In an app that also runs on the web or
Apple TV, show something else where `Platform.OS === "web" || Platform.isTV`.

`list` returns contacts by name, in the order of the device's language. `name`
finds text anywhere in the name, in any case. For a very long list, load pages
with `offset` and `limit`:

```ts
const first = await Contacts.list({ limit: 100 });
const second = await Contacts.list({ offset: 100, limit: 100 });
```

## The permission

`requestPermission()` asks the first time and returns the access after that;
Android asks once more after a refusal. `permission()` never asks. The answer is
a text, so compare it: `if ("denied")` is true too.

| Access      | Meaning                                                                        |
| ----------- | ------------------------------------------------------------------------------ |
| `granted`   | Every contact                                                                  |
| `limited`   | Only the contacts the user chose, on iOS 18 or later                           |
| `denied`    | None. The user can change it in the settings (`Linking.openSettings()`)        |
| `not-asked` | The app has not asked, or the user closed Android's question without an answer |

With `limited`, every call works on the chosen contacts and on those the app
added. `showAccessPickerIOS()` lets the user choose more:

```tsx
import { Contacts, ContactsError } from "@crosstive/contacts";
import { useEffect, useState } from "react";
import { Button, Platform, Text } from "react-native";

export function ShareMore({ onAdded }: { onAdded: () => void }) {
  const [limited, setLimited] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (Platform.OS !== "ios" || Platform.isTV) return;
    void Contacts.permission().then((access) =>
      setLimited(access === "limited"),
    );
  }, []);

  const choose = async () => {
    try {
      const added = await Contacts.showAccessPickerIOS();
      setMessage(`${added.length} added`);
      if (added.length > 0) onAdded();
    } catch (error) {
      if (!(error instanceof ContactsError)) throw error;
      setMessage(error.message);
    }
  };

  // Android and older iOS have no `limited`, so nothing is shown there.
  if (!limited) return null;
  return (
    <>
      <Button title="Share more contacts" onPress={choose} />
      <Text>{message}</Text>
    </>
  );
}
```

It returns the IDs of the contacts the user added, and an empty list when they
added none. The user can also take contacts back there, which it does not tell,
so load your list again. With `granted` it shows nothing and returns an empty
list. Without access it fails with `permission-denied`, and on Android with
`unavailable`.

## Pictures

`hasImage` tells whether a contact has one. `image(id)` writes it to the
cache directory and returns its `file://` URI, or `null` without one:

```tsx
const uri = contact.hasImage ? await Contacts.image(contact.id) : null;
```

The system may clear that directory, so ask again instead of keeping the URI. A
changed picture gets a new URI.

## Adding and changing

```ts
const id = await Contacts.add({
  givenName: "Ada",
  familyName: "Lovelace",
  company: "Analytical Engines",
  phones: [{ label: "mobile", value: "+44 20 7946 0000" }],
  emails: [{ label: "work", value: "ada@example.com" }],
  birthday: "--12-10",
});

// Only the fields that are set change.
await Contacts.update(id, { jobTitle: "Programmer" });

// A list holds all its entries: pass the ones to keep too.
const contact = await Contacts.find(id);
await Contacts.update(id, {
  phones: [
    ...(contact?.phones ?? []),
    { label: "home", value: "+44 20 7946 0001" },
  ],
});

// An empty text or list clears a field.
await Contacts.update(id, { company: "", emails: [] });

await Contacts.remove(id);
```

- **A birthday** is `1990-04-01`, or `--04-01` without a year.
- **An entry you pass unchanged** stays as it is, with what only the contacts
  app shows, such as a default number.
- **An entry without a value** in `phones`, `emails`, or `addresses` is left out.
- **A new contact** goes to the account the user keeps new contacts in. Before
  Android 13 the app cannot know that account: `add` then keeps the contact on
  the device only, where no account syncs it. `showNew` lets the user choose the
  account on every version.

To let the user look over a contact before it is saved, open the system's form:

```ts
const saved = await Contacts.showNew({
  givenName: "Ada",
  phones: [{ label: "mobile", value: "+44 20 7946 0000" }],
});
```

It returns `false` when the user left the form.

## Labels

`label` is the same word on both platforms, in any language of the device:
`home`, `work`, `mobile`, `main`, `other`, `home fax`, `work fax`, `other fax`,
or `pager`. Android has further ones for a phone, such as `car`. Another word is
the user's own label, and `null` means none. Phones
take all of them; on Android an email has `home`, `work`, `mobile`, and `other`
of its own, an address `home`, `work`, and `other`, and the rest are kept as the
user's labels.

## Changes

`onChanged` tells that contacts changed, by this app or another, while the app
runs. It does not say which: read them again. Changes close together arrive as
one event. A listener added before the user allowed the contacts starts with the
first call after the user did.

## Errors

A failed call rejects with a `ContactsError` and one of these codes. Closing a
system screen is no error.

| `code`              | When                                                                                   | What to do                                     |
| ------------------- | -------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `permission-denied` | The user has not allowed the contacts                                                  | Call `requestPermission`, or show how to allow |
| `not-found`         | `image`, `update`, or `remove` got an ID no contact has. `find` returns `null` instead | Load the list again                            |
| `busy`              | The app is not on screen, or another screen of this module is open                     | Call from a tap, once                          |
| `invalid-input`     | `birthday` is no day in its form, or `add` got no field. `message` says which          | Correct the field                              |
| `unavailable`       | The device has no contacts app                                                         | Hide the button                                |
| `failed`            | The system reported a problem. `message` says which                                    | Show or report the message                     |

## Platform notes

- **What `pick` returns.** iOS returns the whole contact. Android 17 and later
  returns its name, phones, and emails. Before Android 17 the system's list
  shows phone numbers, and the result has the name and the number the user
  chose; when the app may read the contacts, the list shows contacts and the
  result is the whole one.
- **A contact without a name or a company** has an empty `name`. Show its first
  phone or email instead.
- **IDs belong to the device.** When the user joins two contacts, one of their
  IDs is gone, and `find` returns `null` for it.
- **The ID from `pick` on Android 17** can have another form than the one `list`
  returns for the same contact. Every call takes both.
- **On Android a contact can come from several accounts.** `update` writes to
  all of them, and `remove` deletes it from all.
- **`showNew` on Android** opens the contacts app and returns what it reports.
  An app that reports nothing makes the result `false`, even when the user saved
  the contact. One that opens as an app of its own does so at once, while its
  form is still open.
- **The text of a contact's note** cannot be read: Apple allows it only to apps
  with an entitlement.
- **The web** has no contacts: every call rejects with `unavailable`, and
  `onChanged` never fires.
