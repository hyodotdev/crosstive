---
title: Payments
description: Takes a payment with Apple Pay and Google Pay, with their payment sheets and official buttons. Implemented in Swift with PassKit and in Kotlin with Google's wallet library.
generated: api payments
---

```bash
npx crosstive add payments
```

```tsx
import { useEffect, useState } from "react";
import { Alert } from "react-native";

import {
  PayButton,
  Payments,
  PaymentsError,
  type CardNetwork,
  type PaymentRequest,
} from "@crosstive/payments";

const networks: CardNetwork[] = ["visa", "mastercard", "amex"];

const order: PaymentRequest = {
  merchantName: "Leaf Tea",
  country: "US",
  currency: "USD",
  total: "12.50",
  items: [
    { label: "Green tea", amount: "9.50" },
    { label: "Shipping", amount: "3.00" },
  ],
  networks,
  apple: { merchantId: "merchant.com.example.tea" },
  google: {
    gateway: { gateway: "example", gatewayMerchantId: "your-id" },
    test: true,
  },
};

export function Checkout(props: {
  charge: (token: string) => Promise<boolean>;
}) {
  const [canPay, setCanPay] = useState(false);

  useEffect(() => {
    Payments.readiness({ networks, testAndroid: true })
      .then((answer) => setCanPay(answer !== "unavailable"))
      .catch(() => setCanPay(false)); // such as on the web
  }, []);

  const pay = async () => {
    try {
      const payment = await Payments.pay(order);
      if (!payment) return; // The user closed the sheet.
      // Apple's sheet waits for `finish`, also when the server does not answer.
      const paid = await props.charge(payment.token).catch(() => false);
      await Payments.finish(paid);
    } catch (error) {
      if (!(error instanceof PaymentsError)) throw error;
      Alert.alert("The payment did not work", error.message);
    }
  };

  if (!canPay) return null;
  return <PayButton title="buy" style={{ height: 48 }} onPressed={pay} />;
}
```

The user confirms with a face or a finger, and your app gets their card, encrypted. The app never
sees the number, and nothing is charged yet: your server sends the token to your payment provider,
such as Stripe, Adyen, or Toss Payments.

This is for goods and services outside the app, such as tea or a taxi. Apple and Google want in-app
purchases for digital goods. Use a library for those, such as [openiap](https://openiap.dev).

## Setup

You need an account at a payment provider that takes Apple Pay and Google Pay.

- **iOS:** make a merchant ID on Apple's developer site, and follow your payment provider to give
  it a certificate. Then add the ID to `crosstive.json`, turn on Apple Pay for the app's ID, and
  build the app again:

  ```json
  {
    "ios": {
      "entitlements": {
        "com.apple.developer.in-app-payments": ["merchant.com.example.tea"]
      }
    }
  }
  ```

- **Android:** take `gateway` from the documents of your payment provider. With `test` no
  card is charged, and any app may try it. For real payments, ask for access in the
  [Google Pay console](https://pay.google.com/business/console). Then set `merchantId`, and leave out
  `test` here and `testAndroid` in `readiness`.

Not on the web: every call rejects with `unavailable` there.

## Charge the card

`pay` resolves when the user agrees. On iOS the sheet stays open and waits for `finish`, which
shows a check mark or a failure. Tell it within half a minute, also when your server
failed. Google's sheet is closed already, and `finish` does nothing there, so show the result
yourself.

`token` is what your payment provider wants: on iOS Apple's payment data as JSON, and on Android
what the gateway made of the card. In the iOS simulator the sheet works with cards of its own, and
`token` is empty.

## Ask for an address

`needsEmail`, `needsPhoneNumber`, `needsBillingAddress`, and `needsShippingAddress` add fields to the
sheet, which the user has filled in already. The answers come with the payment. Ask only for what
the order needs.

The total is fixed once the sheet shows. Ask for the address first where the shipping
costs depend on it.

## No card yet

`readiness` answers `needs-card` when the phone can pay and has no card. Google's sheet lets the
user add one. On iOS open Wallet for them:

```ts
import { Payments } from "@crosstive/payments";
import { Platform } from "react-native";

export async function preparePayment() {
  if (Platform.OS === "ios" && (await Payments.readiness()) === "needs-card") {
    await Payments.addCardIOS();
  }
}
```

## The button

Apple and Google allow only their own buttons for this, which `PayButton` shows in the user's
language. Give it a height of at least 44, and nothing on top. `title`, `color`, and `cornerRadius`
change what they allow to change. With the title `pay`, Google's button says "Pay with" and Apple's
"Continue with".
