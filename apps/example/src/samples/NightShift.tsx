import { useCallback, useEffect, useState } from "react";

import {
  BackgroundTasks,
  type BackgroundTasksPermission,
} from "@crosstive/background-tasks";

import { clearShifts, onShift, shifts, TASK } from "../nightShift";
import { Button, Card, Label, Row, Screen, Toggle } from "../ui";

/** Work that goes on while the app is closed, and a list of when it did. */
export function NightShift() {
  const [scheduled, setScheduled] = useState(false);
  const [permission, setPermission] =
    useState<BackgroundTasksPermission | null>(null);
  const [list, setList] = useState(shifts);

  const refresh = useCallback(async () => {
    setScheduled((await BackgroundTasks.scheduled()).includes(TASK));
    setPermission(await BackgroundTasks.permission());
  }, []);
  useEffect(() => {
    refresh();
    return onShift(() => setList(shifts()));
  }, [refresh]);

  const toggle = async (on: boolean) => {
    if (on) {
      await BackgroundTasks.schedule(TASK, { everyMinutes: 15 });
    } else {
      await BackgroundTasks.cancel(TASK);
    }
    await refresh();
  };

  return (
    <Screen>
      <Card>
        <Toggle
          label="Work every 15 minutes or so"
          value={scheduled}
          onChange={toggle}
        />
        <Row
          label="Background work"
          value={
            permission === null
              ? ""
              : permission === "granted"
                ? "Allowed"
                : "Turned off"
          }
        />
        <Label kind="muted">
          Close the app and come back later: the system picks the moment, and
          every shift is listed below.
        </Label>
        <Button
          quiet
          disabled={!scheduled}
          title="Work a shift now"
          onPress={() => BackgroundTasks.runNow(TASK)}
        />
      </Card>
      <Card>
        <Label kind="title">Shifts</Label>
        {list.length === 0 && <Label kind="muted">None yet.</Label>}
        {list.map(({ at, appWas }) => (
          <Row
            key={at}
            label={new Date(at).toLocaleString()}
            value={appWas === "active" ? "App open" : "App away"}
          />
        ))}
        {list.length > 0 && (
          <Button
            quiet
            title="Clear"
            onPress={() => {
              clearShifts();
              setList([]);
            }}
          />
        )}
      </Card>
    </Screen>
  );
}
