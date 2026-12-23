# @crosstive/payments

Apple Pay and Google Pay in a React Native app: the payment sheet, the encrypted card for your
server, and the official buttons. PassKit in Swift, and Google's wallet library in Kotlin.

**Works on:** iOS, Android.

```tsx
import { PayButton, Payments, type PaymentRequest } from "@crosstive/payments";

export function Checkout(props: {
  request: PaymentRequest;
  charge: (token: string) => Promise<boolean>;
}) {
  const pay = async () => {
    const payment = await Payments.pay(props.request);
    if (payment) await Payments.finish(await props.charge(payment.token));
  };
  return <PayButton title="buy" style={{ height: 48 }} onPressed={pay} />;
}
```

For digital goods, Apple and Google ask for their own in-app purchases instead.

## Install

```bash
npx crosstive add payments
npm install
```

Then build the app again: `npm run ios` or `npm run android`. An app whose
native projects you maintain by hand runs `pod install` and
`npx crosstive doctor`, which names what to add.

Behavior, setup, and platform differences are in the
[documentation](https://crosstive.hyo.dev/modules/payments). Every member, type, and error code is in
[`generated/reference.md`](https://github.com/hyodotdev/crosstive/blob/main/modules/payments/generated/reference.md),
which is generated from the module's Rust spec.
