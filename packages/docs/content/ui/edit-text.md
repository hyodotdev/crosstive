---
title: EditText
description: A text field with a label, an error, a counter, and room for icons at both ends.
generated: ui EditText, props EditText
---

## Read what is typed

Keep the text in state. Without `value` the field stays empty.

```tsx
const [email, setEmail] = useState("");

<EditText
  label="Email"
  value={email}
  onChangeText={setEmail}
  autoComplete="email"
  textInputProps={{ keyboardType: "email-address" }}
/>;
```

`textInputProps` takes every other prop of React Native's
[`TextInput`](https://reactnative.dev/docs/textinput).

## Show an error

While `error` is set, the field turns red and is announced as invalid. Check
the value in `onBlur` or when the form is sent, not while the person types.

## Move to the next field

A `ref` receives the native input.

```tsx
import type { TextInputInstance } from "react-native";

const password = useRef<TextInputInstance>(null);

<EditText label="Email" onSubmitEditing={() => password.current?.focus()} />
<EditText label="Password" ref={password} secureTextEntry />
```

## Write more than one line

```tsx
<EditText
  label="Note"
  maxLength={120}
  multiline
  numberOfLines={4}
  onChangeText={setNote}
  value={note}
/>
```

In a browser the field is four lines tall. On iOS and Android it starts with one
line and grows to four; for a taller start, set `styles={{ input: { minHeight: 96 } }}`.
Longer text scrolls. `maxLength` shows a counter below it.

## Put something inside it

An icon in `startElement` or `endElement` follows the color of the field as it
gains focus or shows an error. A function gets that color, for an element that
colors itself.
