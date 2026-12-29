import { type ReactNode, useEffect, useState } from "react";

import {
  FirebaseAnalytics,
  FirebaseAnalyticsError,
} from "@crosstive/firebase-analytics";
import {
  FirebaseCrashlytics,
  FirebaseCrashlyticsError,
} from "@crosstive/firebase-crashlytics";
import {
  FirebaseMessaging,
  FirebaseMessagingError,
} from "@crosstive/firebase-messaging";
import {
  FirebaseRemoteConfig,
  FirebaseRemoteConfigError,
} from "@crosstive/firebase-remote-config";

import {
  Button,
  Card,
  type IconName,
  Label,
  Row,
  Screen,
  useColors,
} from "../ui";

/** What a Firebase error means to the person who reads it. */
function explain(error: unknown): string {
  if (
    !(error instanceof FirebaseMessagingError) &&
    !(error instanceof FirebaseAnalyticsError) &&
    !(error instanceof FirebaseCrashlyticsError) &&
    !(error instanceof FirebaseRemoteConfigError)
  ) {
    throw error;
  }
  switch (error.code) {
    case "not-configured":
      return "Not done: the app has no Firebase keys.";
    case "unavailable":
      return "Not done: this device has no push service.";
    case "invalid-input":
      return `Not done: Firebase takes no such event. ${error.message}`;
    case "rate-limited":
      return "Not done: the app asked too often. Try again later.";
    case "network":
      return "Not done: Firebase could not be reached.";
    case "failed":
      return `Firebase reported: ${error.message}`;
  }
}

/** One thing Firebase does, with a button and what came of it. */
function Action({
  title,
  children,
  icon,
  button,
  run,
}: {
  title: string;
  children: ReactNode;
  icon: IconName;
  button: string;
  /** Returns what to tell the user. */
  run: () => Promise<string>;
}) {
  const [result, setResult] = useState<string | null>(null);
  const press = async () => setResult(await run().catch(explain));
  return (
    <Card>
      <Label kind="title">{title}</Label>
      <Label kind="muted">{children}</Label>
      {result !== null && <Label>{result}</Label>}
      <Button quiet icon={icon} title={button} onPress={press} />
    </Card>
  );
}

/** Whether the app has keys, and what the last run left. */
function Status() {
  const colors = useColors();
  /** `null` until Firebase answers; a text when it cannot. */
  const [crashed, setCrashed] = useState<boolean | string | null>(null);
  useEffect(() => {
    FirebaseCrashlytics.didCrashLastRun().then(setCrashed, (error) =>
      setCrashed(explain(error)),
    );
  }, []);
  if (typeof crashed === "string") {
    return (
      <Card>
        <Label kind="title" color={colors.amber}>
          No Firebase project yet
        </Label>
        <Label kind="muted">
          The example has no Firebase keys, so every button below says so. Put
          the keys of your own project in crosstive.json and build again; the
          same code then works.
        </Label>
      </Card>
    );
  }
  return (
    <Card>
      <Row
        label="Crashed the last time"
        value={crashed === null ? "" : crashed ? "Yes" : "No"}
      />
    </Card>
  );
}

/** Messages, events, and errors, each through its own Firebase module. */
export function Firebase() {
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    const arrived = FirebaseMessaging.onReceived(({ title, body }) =>
      setMessage([title, body].filter(Boolean).join(": ") || "Only data"),
    );
    return () => arrived.remove();
  }, []);

  return (
    <Screen>
      <Status />
      <Action
        title="Messages"
        icon="bell"
        button="Register this device"
        run={async () => `Send to ${await FirebaseMessaging.register()}`}
      >
        {message ?? "Firebase gives the device an ID that a server sends to."}
      </Action>
      <Action
        title="Events"
        icon="check"
        button="Log an event"
        run={async () => {
          await FirebaseAnalytics.logEvent("sample_opened", {
            sample: "firebase",
          });
          return "Logged sample_opened";
        }}
      >
        What people do in the app, counted in Google Analytics.
      </Action>
      <Action
        title="Errors"
        icon="shield"
        button="Report an error"
        run={async () => {
          const { name, message: text, stack } = new Error("A test error");
          await FirebaseCrashlytics.recordError({ name, message: text, stack });
          return "Recorded. Crashlytics sends it at the next start.";
        }}
      >
        An error with its JavaScript stack, listed in Crashlytics.
      </Action>
      <Action
        title="Remote config"
        icon="download"
        button="Get the values"
        run={async () => {
          await FirebaseRemoteConfig.refresh();
          const names = Object.keys(FirebaseRemoteConfig.all() ?? {});
          return names.length > 0 ? names.join(", ") : "The project has none.";
        }}
      >
        Values that change in the Firebase console, without a new version.
      </Action>
    </Screen>
  );
}
