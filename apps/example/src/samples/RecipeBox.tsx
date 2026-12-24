import { Spotlight } from "@crosstive/spotlight";
import { useEffect, useState } from "react";
import { openSample } from "../address";
import { Button, Card, Empty, Label, Row, Screen, useColors } from "../ui";

const RECIPES = [
  {
    id: "pancakes",
    title: "Lemon pancakes",
    text: "Flour, milk, two eggs, and the skin of a lemon.",
    keywords: ["breakfast"],
  },
  {
    id: "soup",
    title: "Pumpkin soup",
    text: "Pumpkin, ginger, and coconut milk.",
    keywords: ["dinner", "vegan"],
  },
  {
    id: "salad",
    title: "Noodle salad",
    text: "Glass noodles, cucumber, and peanuts.",
    keywords: ["lunch", "picnic"],
  },
];

type Asked = { recipe?: string; search?: string };

let asked: Asked = {};
let changed = () => {};

/** Goes to the right screen, whatever the app shows now. */
function show(next: Asked) {
  asked = next;
  openSample("recipe-box");
  changed();
}

if (Spotlight.isAvailable()) {
  Spotlight.onOpened(({ id }) => show({ recipe: id }));
  Spotlight.onSearched(({ text }) => show({ search: text }));
}

/** Recipes that the search of the phone finds. */
export function RecipeBox() {
  const colors = useColors();
  const [{ recipe: shown, search = "" }, setAsked] = useState(asked);
  const [status, setStatus] = useState("");

  useEffect(() => {
    changed = () => setAsked(asked);
    return () => {
      changed = () => {};
      asked = {};
    };
  }, []);

  if (!Spotlight.isAvailable()) {
    return (
      <Empty icon="sparkle" color={colors.amber} title="No Spotlight here">
        It is the search of the iPhone and iPad.
      </Empty>
    );
  }

  const add = async () => {
    await Spotlight.set(
      RECIPES.map((recipe) => ({ ...recipe, group: "recipes" })),
    );
    setStatus("Go to the Home Screen, pull down, and search for “lemon”.");
  };
  const clear = async () => {
    await Spotlight.removeGroup("recipes");
    setStatus("The phone no longer finds them.");
  };

  const recipe = RECIPES.find((one) => one.id === shown);
  const found = RECIPES.filter((one) =>
    `${one.title} ${one.text}`.toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <Screen>
      {recipe && (
        <Card>
          <Label kind="muted">You found it in Spotlight</Label>
          <Label kind="title">{recipe.title}</Label>
          <Label>{recipe.text}</Label>
          <Button quiet title="All recipes" onPress={() => setAsked({})} />
        </Card>
      )}
      <Card>
        <Label kind="title">
          {search ? `Recipes with “${search}”` : "Recipes"}
        </Label>
        {found.map((one) => (
          <Row key={one.id} label={one.title} value={one.keywords[0]} />
        ))}
        {found.length === 0 && <Label kind="muted">None of them has it.</Label>}
        {search !== "" && (
          <Button quiet title="All recipes" onPress={() => setAsked({})} />
        )}
      </Card>
      <Card>
        <Button title="Add to the phone's search" onPress={add} />
        <Button quiet title="Remove from it" onPress={clear} />
        {status !== "" && <Label kind="muted">{status}</Label>}
      </Card>
    </Screen>
  );
}
