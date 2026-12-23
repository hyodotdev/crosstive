import { AppIntents, type AskedIntent } from "@crosstive/app-intents";
import { useEffect, useState } from "react";
import { openSample } from "../address";
import { Button, Card, Empty, Label, Row, Screen, useColors } from "../ui";

const DRINKS = [
  { id: "tea", title: "Tea", symbol: "cup.and.saucer" },
  { id: "lemonade", title: "Lemonade", synonyms: ["Lemon soda"] },
  { id: "water", title: "Water", symbol: "drop" },
];

type Order = { key: string; drink: string; cups: number; by: string };

let orders: Order[] = [];
let changed = () => {};

function order(drink: string, cups: number, by: string) {
  orders = [{ key: `${Date.now()}`, drink, cups, by }, ...orders];
  changed();
}

const titleOf = (id: unknown) => DRINKS.find((one) => one.id === id)?.title;

/** Answers Siri and Shortcuts, also while no screen of the app is open. */
async function serve({ id, intent, values }: AskedIntent) {
  // This one opens the app, which then goes to the right screen.
  if (intent === "OpenOrders") return openSample("drink-orders");
  const drink = titleOf(values.drink);
  if (!drink) return AppIntents.refuse(id, "We do not have that drink.");
  const cups = typeof values.cups === "number" ? values.cups : 1;
  order(drink, cups, "Siri or Shortcuts");
  await AppIntents.answer(id, `${cups} × ${drink}, on the way.`);
}

if (AppIntents.isAvailable()) {
  AppIntents.onAsked(serve);
  void AppIntents.setChoices("drinks", DRINKS);
}

/** A counter that takes orders from the screen, from Siri, and from Shortcuts. */
export function DrinkOrders() {
  const colors = useColors();
  const [shown, setShown] = useState(orders);

  useEffect(() => {
    changed = () => setShown(orders);
    changed();
    return () => {
      changed = () => {};
    };
  }, []);

  const tap = async (drink: (typeof DRINKS)[number]) => {
    order(drink.title, 1, "You, here");
    // Siri suggests what people do often.
    await AppIntents.donate("OrderDrink", { drink: drink.id }).catch(
      console.warn,
    );
  };

  if (!AppIntents.isAvailable()) {
    return (
      <Empty icon="sparkle" color={colors.violet} title="No App Intents here">
        They need an iPhone or iPad with iOS 16.
      </Empty>
    );
  }
  return (
    <Screen>
      <Card>
        <Label kind="title">What will it be?</Label>
        <Label kind="muted">
          Or say “Order a drink with Crosstive Example” to Siri, also when this
          app is closed.
        </Label>
        {DRINKS.map((drink) => (
          <Button
            key={drink.id}
            quiet
            title={drink.title}
            onPress={() => tap(drink)}
          />
        ))}
      </Card>
      {shown.length > 0 && (
        <Card>
          <Label kind="title">Orders</Label>
          {shown.map((one) => (
            <Row
              key={one.key}
              label={`${one.cups} × ${one.drink}`}
              value={one.by}
            />
          ))}
        </Card>
      )}
    </Screen>
  );
}
