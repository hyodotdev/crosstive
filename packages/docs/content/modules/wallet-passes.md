---
title: WalletPasses
description: Tickets, boarding passes, coupons, and member cards in Apple Wallet and Google Wallet, with Apple's own button. Implemented in Swift and Kotlin.
generated: api wallet-passes
---

```bash
npx crosstive add wallet-passes
```

```ts
import { WalletPasses } from "@crosstive/wallet-passes";
import { Platform } from "react-native";

/** What your server made for a ticket. */
type Ticket = { pkpassUrl: string; googleJwt: string };

/** Resolves with whether the ticket is in the wallet. */
export async function keepTicket(ticket: Ticket): Promise<boolean> {
  if (Platform.OS === "ios") return WalletPasses.addIOS([ticket.pkpassUrl]);
  if (Platform.OS === "android")
    return WalletPasses.addAndroid(ticket.googleJwt);
  return false;
}
```

The user sees the pass first, and decides. It then shows on the lock screen when it is time, works
without a network, and your server can change it later.

For payments with a card in the wallet, use [Payments](/modules/payments).

## Your server makes the pass

A pass is signed with a key that must not be in the app, so the app only fetches it.

- **Apple** wants a `.pkpass` file. Make a pass type ID and its certificate on Apple's developer site,
  and sign the file as
  [Apple describes](https://developer.apple.com/documentation/walletpasses/building-a-pass).
- **Google** wants a token, a JWT signed by a service account. Open an issuer account in the
  [Google Wallet console](https://pay.google.com/business/console), and make the token as
  [Google describes](https://developers.google.com/wallet/generic/use-cases/jwt). Until Google
  approves the account, only its test users can add passes.

`crosstive.json` needs nothing for `addIOS` and `addAndroid`.

## Show the button

Ask `canAdd` first. Some Android phones have no Google Wallet, and an iPad may have no wallet for passes.
Apple and Google both want their own button for this:

```tsx
import { useEffect, useState } from "react";
import { Platform } from "react-native";

import { AddPassButton, WalletPasses } from "@crosstive/wallet-passes";

export function AppleWalletButton({ url }: { url: string }) {
  const [canAdd, setCanAdd] = useState(false);
  useEffect(() => {
    // Fails on a platform without the module.
    WalletPasses.canAdd().then(setCanAdd, () => setCanAdd(false));
  }, []);

  if (!canAdd || Platform.OS !== "ios") return null;
  return (
    <AddPassButton
      style={{ width: 200, height: 52 }}
      onPressed={() => WalletPasses.addIOS([url])}
    />
  );
}
```

On Android, take the button from
[Google's brand guidelines](https://developers.google.com/wallet/generic/resources/brand-guidelines) in
the languages of your app, and show it as a picture that can be pressed.

## Is it there already?

On iOS an app sees the passes of its own team, once it is signed for their type:

```json
{
  "ios": {
    "entitlements": {
      "com.apple.developer.pass-type-identifiers": [
        "$(TeamIdentifierPrefix)pass.com.example.ticket"
      ]
    }
  }
}
```

```ts
import { WalletPasses } from "@crosstive/wallet-passes";
import { Platform } from "react-native";

/** Opens Apple Wallet with a ticket, if it is there. */
export async function showTicket(serialNumber: string): Promise<boolean> {
  if (Platform.OS !== "ios") return false;
  return WalletPasses.openIOS("pass.com.example.ticket", serialNumber);
}
```

Google tells no app what is in the user's wallet.
