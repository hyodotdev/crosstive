import { useEffect, useState } from "react";

import {
  type ChosenAction,
  QuickActions,
  QuickActionsError,
} from "@crosstive/quick-actions";

import { pictureUri } from "../assetUri";
import { Button, Card, Label, Row, Screen } from "../ui";

const imageUriAndroid = pictureUri(require("../../assets/icons/note.png"));

/** Puts actions on the app's icon, and shows the one that was chosen. */
export function QuickStart() {
  const [chosen, setChosen] = useState<ChosenAction | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const subscription = QuickActions.onChosen(setChosen);
    return () => subscription.remove();
  }, []);

  const add = async () => {
    try {
      await QuickActions.set([
        {
          id: "new-note",
          title: "New note",
          subtitle: "Start writing",
          symbolIOS: "square.and.pencil",
          imageUriAndroid,
          data: { from: "icon" },
        },
        { id: "search", title: "Search", symbolIOS: "magnifyingglass" },
      ]);
      setMessage("Go to the home screen and hold the app's icon.");
    } catch (error) {
      if (!(error instanceof QuickActionsError)) throw error;
      setMessage(error.message);
    }
  };

  const remove = async () => {
    await QuickActions.set([]);
    setMessage("The actions are gone.");
  };

  return (
    <Screen>
      <Button icon="ticket" title="Add quick actions" onPress={add} />
      <Button quiet title="Remove them" onPress={remove} />
      {message !== null && <Label kind="muted">{message}</Label>}
      {chosen !== null && (
        <Card>
          <Label kind="title">You chose</Label>
          <Row label="Action" value={chosen.id} />
          <Row label="Data" value={JSON.stringify(chosen.data)} />
        </Card>
      )}
    </Screen>
  );
}
