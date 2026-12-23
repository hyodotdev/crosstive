# @crosstive/wallet-passes

Tickets, boarding passes, and member cards of a React Native app in Apple Wallet and Google Wallet.
PassKit in Swift, and Google's wallet library in Kotlin.

**Works on:** iOS, Android.

```tsx
import { AddPassButton, WalletPasses } from "@crosstive/wallet-passes";
import { Platform } from "react-native";

/** Apple's button, which adds the ticket at `url`. */
export function TicketButton({ url }: { url: string }) {
  if (Platform.OS !== "ios") return null;
  return (
    <AddPassButton
      style={{ width: 200, height: 52 }}
      onPressed={() => WalletPasses.addIOS([url])}
    />
  );
}
```

Your server makes and signs the pass, for Apple as a `.pkpass` file and for Google as a token.

## Install

```bash
npx crosstive add wallet-passes
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/wallet-passes). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/wallet-passes/generated/reference.md),
which is generated from the module's Rust spec.
