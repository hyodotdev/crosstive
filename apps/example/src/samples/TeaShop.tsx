import { useEffect, useState } from "react";
import { StyleSheet } from "react-native";

import {
  PayButton,
  Payments,
  PaymentsError,
  type PayReadiness,
} from "@crosstive/payments";

import { Card, Label, Row, Screen, Segmented } from "../ui";

const SIZES = { small: "9.50", large: "16.00" };
const SHIPPING = "3.00";

type Size = keyof typeof SIZES;

const sum = (size: Size) => (Number(SIZES[size]) + Number(SHIPPING)).toFixed(2);

/** A shop with one tea, and the button that pays for it. */
export function TeaShop() {
  const [size, setSize] = useState<Size>("small");
  const [readiness, setReadiness] = useState<PayReadiness>();
  const [message, setMessage] = useState(
    "Only test cards. Nothing is charged.",
  );

  useEffect(() => {
    void Payments.readiness({ testAndroid: true }).then(setReadiness);
  }, []);

  const pay = async () => {
    try {
      const payment = await Payments.pay({
        merchantName: "Leaf Tea",
        country: "US",
        currency: "USD",
        total: sum(size),
        items: [
          { label: "Green tea", amount: SIZES[size] },
          { label: "Shipping", amount: SHIPPING },
        ],
        needsEmail: true,
        apple: { merchantId: "merchant.io.github.hyodotdev.crosstive.example" },
        google: {
          gateway: {
            gateway: "example",
            gatewayMerchantId: "exampleGatewayMerchantId",
          },
          test: true,
        },
      });
      if (!payment) return setMessage("You closed the sheet.");
      // A real shop sends `payment.token` to its server here.
      await Payments.finish(true);
      setMessage(`Paid with ${payment.card || payment.network}.`);
    } catch (error) {
      if (!(error instanceof PaymentsError)) throw error;
      setMessage(error.message);
    }
  };

  return (
    <Screen>
      <Card>
        <Label kind="title">Green tea</Label>
        <Segmented
          options={["small", "large"]}
          value={size}
          onChange={setSize}
          labelOf={(option) => (option === "small" ? "50 g" : "100 g")}
        />
        <Row label="Tea" value={`$${SIZES[size]}`} />
        <Row label="Shipping" value={`$${SHIPPING}`} />
        <Row label="In all" value={`$${sum(size)}`} />
      </Card>
      {readiness === "unavailable" ? (
        <Label kind="muted">
          This device cannot pay with Apple Pay or Google Pay.
        </Label>
      ) : (
        <PayButton title="buy" style={styles.button} onPressed={pay} />
      )}
      <Label kind="muted">{message}</Label>
    </Screen>
  );
}

const styles = StyleSheet.create({ button: { height: 48 } });
