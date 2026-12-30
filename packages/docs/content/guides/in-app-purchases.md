---
title: Sell in-app purchases
description: Sell digital goods and subscriptions through the App Store and Google Play with crosstive-iap, the OpenIAP library for Crosstive apps.
---

[`crosstive-iap`](https://www.npmjs.com/package/crosstive-iap) sells coins, a premium
upgrade, or a subscription through the store the app came from. It uses StoreKit 2 on iOS,
and Google Play, Meta Horizon, or the Amazon Appstore on Android. It is part of
[OpenIAP](https://openiap.dev), so its calls match `react-native-iap` and `expo-iap`.

For goods and services outside the app, such as a taxi or a pair of shoes, use
[Payments](/modules/payments) instead.

## Install it

`crosstive-iap` 0.2 needs Crosstive 0.3.

```bash
npm install crosstive-iap
npm run ios
npm run android
```

There is nothing to add to `crosstive.json`. Before the app can load a product, create it
in the store and add a tester: [iOS](https://openiap.dev/docs/ios-setup),
[Android](https://openiap.dev/docs/android-setup).

## Sell a product

`useIAP` connects to the store while the screen is open. This screen sells one product,
`premium`, which the user buys once:

```tsx
import { useEffect } from "react";
import { Alert, Button, View } from "react-native";

import { ErrorCode, useIAP, type Purchase } from "crosstive-iap";

async function unlock(purchase: Purchase) {
  const response = await fetch("https://api.example.com/purchases", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      product: purchase.productId,
      token: purchase.purchaseToken,
    }),
  });
  if (!response.ok) throw new Error("The purchase could not be checked");
}

export default function Store() {
  const {
    connected,
    products,
    fetchProducts,
    requestPurchase,
    finishTransaction,
  } = useIAP({
    onPurchaseSuccess: async (purchase) => {
      try {
        await unlock(purchase);
        await finishTransaction({ purchase, isConsumable: false });
      } catch (error) {
        console.warn("The purchase is not finished yet", error);
      }
    },
    onPurchaseError: (error) => {
      if (error.code === ErrorCode.UserCancelled) return;
      Alert.alert("Purchase failed", error.message);
    },
  });

  useEffect(() => {
    if (connected) {
      fetchProducts({ skus: ["premium"] }).catch(console.warn);
    }
  }, [connected, fetchProducts]);

  return (
    <View>
      {products.map((product) => (
        <Button
          key={product.id}
          title={`${product.title}: ${product.displayPrice}`}
          onPress={() => {
            requestPurchase({
              request: {
                apple: { sku: product.id },
                google: { skus: [product.id] },
              },
              type: "in-app",
            }).catch(console.warn);
          }}
        />
      ))}
    </View>
  );
}
```

- **Check the purchase on your server** before you unlock anything. OpenIAP shows
  [how](https://openiap.dev/docs/features/validation).
- **Finish every purchase** once the user has what they paid for. Google Play refunds one
  that is not finished within three days.
- **Set `isConsumable` to `true`** for a product the user can buy again, such as coins.
- **Offer a way to restore purchases.** Apple asks for it. `useIAP` returns
  `restorePurchases`.

Subscriptions and pending purchases are in OpenIAP's
[purchase guide](https://openiap.dev/docs/features/purchase).

## Where it works

| Platform                    | Store                                                             |
| --------------------------- | ----------------------------------------------------------------- |
| iOS 15.1 or later           | App Store                                                         |
| Android 7 (API 24) or later | Google Play, Meta Horizon, or Amazon Appstore, one for each build |
| Web                         | None: `connected` stays `false`                                   |

An Android release build is for Google Play unless you
[choose another store](https://openiap.dev/docs/setup/crosstive#android-store).
