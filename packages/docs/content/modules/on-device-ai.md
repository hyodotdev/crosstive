---
title: OnDeviceAi
description: Text from the language model built into the device, implemented in Swift with Foundation Models, in Kotlin with Gemini Nano, and in TypeScript on the web with the Prompt API.
generated: api on-device-ai
---

```bash
npx crosstive add on-device-ai
```

```ts
import { OnDeviceAi } from "@crosstive/on-device-ai";

const article =
  "The library opens at nine and closes at six. Members may borrow ten books.";

if ((await OnDeviceAi.availability()) === "available") {
  const points = await OnDeviceAi.summarize(article);
  // ["The library opens at nine.", "Members may borrow ten books."]
}
```

What the model reads and writes stays on the device. It works without a
network and costs nothing per call.

## Setup

Nothing: no permission and no key. What matters is whether the user's device
has a model.

| Platform | Model                        | Where it is                                                                                                                                                         |
| -------- | ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| iOS      | Apple's Foundation Models    | iOS 26 or later on a device with Apple Intelligence, turned on in Settings                                                                                          |
| Android  | Gemini Nano, through ML Kit  | [Phones that Google lists](https://developers.google.com/ml-kit/genai#prompt-device), such as recent Pixel and Galaxy models. An emulator has none                  |
| Web      | The browser's built-in model | [Chrome 148 or later on a computer](https://developer.chrome.com/docs/ai/prompt-api) that has the space and memory for it. Not Safari, Firefox, or a phone's Chrome |

Many people have none of these, so treat it as an extra: keep a way without
it, or hide the feature.

## Show the feature only where it works

`availability` never fails. It answers one of five states:

| State          | What to do                                                         |
| -------------- | ------------------------------------------------------------------ |
| `available`    | Use it                                                             |
| `downloadable` | Offer the download, then call `prepare`                            |
| `downloading`  | Tell the user to come back later                                   |
| `turned-off`   | Tell the user to turn on Apple Intelligence in Settings            |
| `unsupported`  | Hide the feature. This device, system version, or browser has none |

`prepare` downloads the model on Android and in Chrome. That can take minutes
and a few gigabytes, so ask first and show the progress:

```ts
import { OnDeviceAi } from "@crosstive/on-device-ai";

async function download(show: (fraction: number | null) => void) {
  // `fraction` is null when the system does not say how large the model is.
  const progress = OnDeviceAi.onDownloadProgress(({ fraction }) =>
    show(fraction),
  );
  try {
    await OnDeviceAi.prepare();
  } finally {
    progress.remove();
  }
}
```

Chrome starts a download only after a tap or a key press on the page. iOS
downloads its model by itself: until it is there, `availability` says
`downloading` and `prepare` rejects with `not-ready`.

Where the model is already there, `prepare` loads it into memory. Call it when
the user opens the screen, and the first answer comes sooner.

## Work on a text

Three members do the common jobs with instructions of their own:

```ts
import { OnDeviceAi } from "@crosstive/on-device-ai";

const notes = "Rain on Friday. The picnic moves to Sunday at noon.";

await OnDeviceAi.summarize(notes, { maxPoints: 1 }); // ["The picnic moves to Sunday."]
await OnDeviceAi.proofread("She dont like apples."); // "She doesn't like apples."
await OnDeviceAi.rewrite("send me the file now", "professional");
```

The styles of `rewrite` are `shorter`, `longer`, `friendly`, `professional`,
`rephrased`, and `with-emoji`. All three answer in the language of the text.

## Ask for anything

`generate` answers a prompt of yours. Put the rules in `instructions` and what
the user typed in the prompt: the model follows the instructions first, so a
user cannot change the rules by typing new ones.

```ts
import { OnDeviceAi } from "@crosstive/on-device-ai";

const reply = (message: string) =>
  OnDeviceAi.generate(message, {
    instructions:
      "You answer messages for a furniture rental. Write a short, kind reply.",
  });

await reply("Can I return the chairs on Sunday?");
```

| Option         | What it does                                 | Unless set      |
| -------------- | -------------------------------------------- | --------------- |
| `instructions` | Who the model is and how it answers          | None            |
| `history`      | What was said before, oldest first           | None            |
| `images`       | Pictures the prompt is about                 | None            |
| `temperature`  | `0` answers alike each time, `1` varies most | The model's own |
| `maxTokens`    | Cuts the answer off after this many tokens   | Up to the limit |

Browsers ignore `temperature` and `maxTokens`.

### Show the answer while it is written

`onText` gives the whole text so far, not only the new part:

```tsx
import { useEffect, useState } from "react";
import { Button, Text, View } from "react-native";
import { OnDeviceAi, OnDeviceAiError } from "@crosstive/on-device-ai";

export function Ask({ question }: { question: string }) {
  const [answer, setAnswer] = useState("");

  useEffect(() => {
    setAnswer("");
    const subscription = OnDeviceAi.onText(({ text }) => setAnswer(text));
    return () => {
      subscription.remove();
      OnDeviceAi.cancel(); // Another question, or leaving the screen, ends the answer.
    };
  }, [question]);

  const ask = async () => {
    setAnswer("");
    try {
      await OnDeviceAi.generate(question);
    } catch (error) {
      if (!(error instanceof OnDeviceAiError)) throw error;
      if (error.code !== "cancelled") setAnswer(error.message);
    }
  };

  return (
    <View>
      <Button title="Ask" onPress={ask} />
      <Button title="Stop" onPress={() => OnDeviceAi.cancel()} />
      <Text>{answer}</Text>
    </View>
  );
}
```

Only `generate` reports its text. One answer is written at a time: a second
call rejects with `busy`, and `cancel` ends the first with `cancelled`.

### Keep a conversation

The module keeps nothing between calls. Pass what was said before:

```ts
import { OnDeviceAi, type AiMessage } from "@crosstive/on-device-ai";

const history: AiMessage[] = [];

async function say(text: string): Promise<string> {
  const answer = await OnDeviceAi.generate(text, { history });
  history.push({ role: "user", text }, { role: "assistant", text: answer });
  return answer;
}
```

A long conversation ends in `too-long`. Drop the oldest messages then, or
replace them with a summary.

### Ask about a picture

```ts
import { OnDeviceAi } from "@crosstive/on-device-ai";

/** `null` where the model reads no pictures. */
async function describe(uri: string): Promise<string | null> {
  if (!(await OnDeviceAi.supportsImages())) return null;
  return OnDeviceAi.generate("Describe this in one sentence.", {
    images: [uri],
  });
}
```

Apple's model reads pictures from iOS 27. A picture takes a `file://` URI, as
[ImagePicker](/modules/image-picker) returns it, or on the web any address the
page can load.

## Get data instead of text

`generateJson` answers in the shape of a JSON Schema. Use it to sort a text
into categories or to take facts out of it:

```ts
import { OnDeviceAi } from "@crosstive/on-device-ai";

type Order = {
  city: "Seoul" | "Busan";
  tickets: number;
};

const order = (await OnDeviceAi.generateJson(
  "Two tickets to Busan on Friday, please.",
  {
    type: "object",
    properties: {
      city: { type: "string", enum: ["Seoul", "Busan"] },
      tickets: { type: "integer", description: "How many tickets" },
    },
    required: ["city", "tickets"],
  },
)) as Order;
// { city: "Busan", tickets: 2 }
```

The shape is certain, the content is not: the model can still misread a text,
so let the user check what matters.

A schema may use these keys, and any other one rejects with `invalid-input`:

| `type`                         | Its keys                        |
| ------------------------------ | ------------------------------- |
| `object`                       | `properties`, `required`        |
| `array`                        | `items`, `minItems`, `maxItems` |
| `string`                       | `enum`                          |
| `number`, `integer`, `boolean` | None                            |

Each may have a `description`, which the model reads. iOS and browsers hold the
model to the schema while it writes. Android's model is only told the schema,
and the module checks the answer: one that does not fit rejects with
`bad-answer`, and asking again often works.

## How much it can read

The instructions, the history, the prompt, and the answer share one limit, a
few thousand tokens on phones. `tokenLimit` tells the limit and `countTokens`
the size of a text. It returns `null` before iOS 26.4, where the system does
not tell.

```ts
import { OnDeviceAi } from "@crosstive/on-device-ai";

async function fits(text: string): Promise<boolean> {
  const size = await OnDeviceAi.countTokens(text);
  const limit = await OnDeviceAi.tokenLimit();
  return size === null || size < limit * 0.75; // leaves room for the answer
}
```

Split a longer text into parts, summarize each, and summarize the summaries.

## Errors

| Code                   | When                                                                      |
| ---------------------- | ------------------------------------------------------------------------- |
| `unavailable`          | The device has no model, or it is turned off                              |
| `not-ready`            | The model is not downloaded. Call `prepare`                               |
| `busy`                 | Another answer is being written                                           |
| `cancelled`            | `cancel` stopped the answer                                               |
| `too-long`             | The input is longer than the model can hold                               |
| `refused`              | The model does not answer this, for safety. Do not send it again          |
| `unsupported-language` | The model does not know the language                                      |
| `rate-limited`         | Too many calls in a short time. Wait before the next one                  |
| `in-background`        | Android lets only the app in front use the model                          |
| `bad-answer`           | The answer did not fit the schema                                         |
| `invalid-input`        | An empty text, a value out of range, a wrong schema, or a missing picture |
| `failed`               | The system reported something else. `message` says what                   |

A small model makes mistakes and invents facts. Let it change, sort, and shorten
what the user gives it rather than answer questions of fact, and show that
the text was generated.
