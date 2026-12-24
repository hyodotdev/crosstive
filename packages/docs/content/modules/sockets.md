---
title: Sockets
description: TCP, TLS, and UDP for everything that does not speak HTTP, such as printers, sensors, and MQTT brokers. Implemented in Swift and Kotlin.
generated: api sockets
---

```bash
npx crosstive add sockets
```

```ts
import { Sockets } from "@crosstive/sockets";

/** Prints a line on a receipt printer of the network. */
export async function print(host: string, line: string) {
  const { id } = await Sockets.connect(host, 9100);
  await Sockets.write(id, new TextEncoder().encode(`${line}\n`).buffer);
  await Sockets.close(id);
}
```

For a web server use React Native's `fetch` and `WebSocket`. This module is for the
devices and servers that speak something else.

## Setup

- **Android** needs nothing from you: the build adds the permissions.
- **iOS and Apple TV** ask the user before an app reaches another device of the
  same network. Tell them why in `crosstive.json`, and build the app again. A server
  on the internet needs no question.

  ```json
  {
    "ios": {
      "infoPlist": {
        "NSLocalNetworkUsageDescription": "The app finds your receipt printer."
      }
    }
  }
  ```

- **The web** has no sockets, so every call fails with `unavailable` there.

## Read what comes

`read` waits for the next bytes and returns `null` once the other side has sent
everything. TCP carries a stream, not messages: one `write` may come out of two
`read`s, or two of one. Collect the bytes until a whole message is there.

```ts
import { Sockets } from "@crosstive/sockets";

/** Asks a device for one line, such as `STATUS`. */
export async function ask(host: string, port: number, question: string) {
  const { id } = await Sockets.connect(host, port, { timeoutMs: 5000 });
  try {
    await Sockets.write(id, new TextEncoder().encode(`${question}\r\n`).buffer);
    let answer = "";
    while (!answer.includes("\n")) {
      const bytes = await Sockets.read(id);
      if (bytes === null) break;
      answer += String.fromCharCode(...new Uint8Array(bytes));
    }
    return answer.trim();
  } finally {
    await Sockets.close(id);
  }
}
```

Bytes wait in the system until you read them, so a slow app slows the sender down
and loses nothing. Await one `read` before the next.

`finish` tells the other side that nothing more comes, while you still read its
answer. `close` ends both directions at once: a `read` that waits returns `null`, and
a `write` that waits fails with `closed`.

On Android and from iOS 18 on, several `write`s without `await` go out in the order of
the calls, and a `finish` after them. An app that also runs on iOS 15 to 17
[awaits each one](/concepts/js-boundary-and-threads).

`timeoutMs` is the time for all of `connect`: looking up the name, trying each of its
addresses, and setting up TLS. Without it, `connect` fails with `timed-out` after 30
seconds.

## TLS

`secure` encrypts the connection and checks the certificate as a browser does. The
name in the certificate must be the `host` you connect to.

```ts
import { Sockets } from "@crosstive/sockets";

const broker = await Sockets.connect("broker.example.com", 8883, {
  secure: true,
});
```

A certificate that the phone does not trust, such as one the device made itself,
fails with `not-trusted`. A connection that breaks later fails with `closed`, with TLS or
without.

## Let other devices connect

`listen` opens a port, and `accept` waits for the next device:

```ts
import { Sockets } from "@crosstive/sockets";

/** Sends the score to everyone who connects. `stop` ends it. */
export async function shareScore(score: () => string) {
  const server = await Sockets.listen(4040);
  const run = async () => {
    for (;;) {
      const device = await Sockets.accept(server.id);
      if (device === null) return;
      await Sockets.write(
        device.id,
        new TextEncoder().encode(score()).buffer,
      ).catch(() => {});
      await Sockets.close(device.id);
    }
  };
  void run();
  return { stop: () => Sockets.close(server.id) };
}
```

Without a port, the system picks a free one and `listen` returns it. A port that is
taken fails with `port-in-use`.

## UDP

UDP sends single messages without a connection. They come whole or not at all, and
nobody tells when one is lost.

```ts
import { Sockets } from "@crosstive/sockets";

/** Asks a time server for the time, in milliseconds since 1970. */
export async function networkTime(host: string) {
  const { id } = await Sockets.openUdp();
  const timer = setTimeout(() => Sockets.close(id), 3000);
  try {
    const question = new Uint8Array(48);
    question[0] = 0x1b;
    await Sockets.send(id, question.buffer, host, 123);
    const answer = await Sockets.receive(id);
    if (answer === null) return null;
    const seconds = new DataView(answer.data).getUint32(40);
    return (seconds - 2_208_988_800) * 1000;
  } finally {
    clearTimeout(timer);
    await Sockets.close(id);
  }
}
```

`receive` waits until a message comes, so close the socket when you no longer want
to wait: it then returns `null`.

- `broadcast: true` lets the socket send to `255.255.255.255`, which every device of
  the network hears.
- `group` receives what is sent to a multicast group, such as `239.255.255.250`.

Both want Apple's permission on a real iPhone: ask Apple for the multicast
entitlement, and without it `send` fails with `unreachable` or nothing comes.

## Platform notes

- **In the background** iOS ends the connections of an app a few seconds after it
  leaves the screen, and Android when it needs the memory. Connect again when the
  app comes back.
- **When the user refuses the local network** on iOS, `connect` fails with
  `not-allowed` after `timeoutMs`. Until then the question may still be open, which
  iOS does not tell. The user changes the answer in the settings of the app.
- **When the app's JavaScript starts again**, everything open is closed, also a
  connection that was only about to open.
- **Text**: `TextEncoder` makes bytes of it. `String.fromCharCode` reads plain English
  text, as above. For every other language collect all bytes first, and use
  `TextDecoder`: Hermes has it, but the types of React Native do not know it yet.
