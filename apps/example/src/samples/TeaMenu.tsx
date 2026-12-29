import { useRef, useState } from "react";

import { WebView, type WebViewHandle } from "@crosstive/web-views";

import { Button, Card, Label, Row, Screen } from "../ui";
import { teaPage } from "./teaPage";

type Tea = { name: string; price: number };

/** A web page inside the app: the page sends each tea, and the app answers with the order. */
export function TeaMenu() {
  const page = useRef<WebViewHandle>(null);
  const [order, setOrder] = useState<Tea[]>([]);
  const [height, setHeight] = useState(240);
  const total = order.reduce((sum, { price }) => sum + price, 0);

  const change = (next: Tea[]) => {
    setOrder(next);
    const status = next.length ? `${next.length} on the way` : "Order again?";
    page.current?.postMessage({ status });
  };

  return (
    <Screen>
      <Card>
        <Label kind="heading">Tea menu</Label>
        <WebView
          ref={page}
          style={{ height }}
          html={teaPage}
          scrolls={false}
          transparent
          onSized={(size) => setHeight(size.height)}
          onMessageReceived={({ data }) => change([...order, data as Tea])}
        />
      </Card>
      <Card>
        <Label kind="title">Your order</Label>
        {order.length === 0 && <Label>Add a tea from the page above.</Label>}
        {order.map(({ name, price }, index) => (
          <Row key={index} label={name} value={`$${price}`} />
        ))}
        {order.length > 0 && <Row label="Total" value={`$${total}`} />}
      </Card>
      {order.length > 0 && (
        <Button title={`Order for $${total}`} onPress={() => change([])} />
      )}
    </Screen>
  );
}
