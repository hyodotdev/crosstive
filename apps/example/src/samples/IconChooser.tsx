import { useEffect, useState } from "react";

import { AppIcon, AppIconError } from "@crosstive/app-icon";

import { platform } from "../platform";
import { Card, Label, Screen, Segmented } from "../ui";

const USUAL = "Usual";

/** Changes the icon of this app on the home screen. */
export function IconChooser() {
  const [icon, setIcon] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    AppIcon.current().then((name) => setIcon(name ?? USUAL));
  }, []);

  const choose = async (choice: string) => {
    setMessage(null);
    try {
      await AppIcon.set(choice === USUAL ? null : choice);
      setIcon(choice);
      if (platform === "android")
        setMessage("Go to the home screen to see it.");
    } catch (error) {
      if (!(error instanceof AppIconError)) throw error;
      setMessage(error.message);
    }
  };

  return (
    <Screen>
      <Card>
        <Label kind="title">Icon on the home screen</Label>
        {icon !== null && (
          <Segmented
            options={[USUAL, ...(AppIcon.names() ?? [])]}
            value={icon}
            onChange={choose}
          />
        )}
      </Card>
      {message !== null && <Label kind="muted">{message}</Label>}
    </Screen>
  );
}
