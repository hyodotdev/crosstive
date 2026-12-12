import { useEffect, useState } from "react";
import {
  BackHandler,
  StatusBar,
  StyleSheet,
  TVEventControl,
  useColorScheme,
} from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";

import { SystemUi } from "@crosstive/system-ui";

import { onAsked, showInAddress } from "./src/address";
import { Checks } from "./src/Checks";
import { Header } from "./src/Header";
import { countLaunch, Home } from "./src/Home";
import { type Launch, useLaunch } from "./src/launch";
import { platform } from "./src/platform";
import { runsHere, type Sample, samples } from "./src/samples";
import { Stack } from "./src/Stack";
import { useColors } from "./src/ui";
import { Unavailable } from "./src/Unavailable";

/** What the app shows: the menu, a sample, or the checks. */
type Open = Sample | "checks" | null;

const find = (id: string | null): Sample | null =>
  samples.find((sample) => sample.id === id) ?? null;

const firstOpen = ({ checks, sample }: Launch): Open =>
  checks !== null ? "checks" : find(sample);

/**
 * Android's back button and Apple TV's Menu button return to the menu before
 * they leave the app.
 */
function useBackButton(open: Open, onBack: () => void) {
  useEffect(() => {
    if (platform === "tvos") {
      // While the menu shows, the Menu button goes to the TV's home screen.
      if (open === null) {
        TVEventControl.disableTVMenuKey();
      } else {
        TVEventControl.enableTVMenuKey();
      }
    }
    if (platform !== "android" && platform !== "tvos") {
      return;
    }
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        if (open === null) {
          return false;
        }
        onBack();
        return true;
      },
    );
    return () => subscription.remove();
  }, [open]);
}

function Screens({ launch }: { launch: Launch }) {
  const [launches] = useState(countLaunch);
  const [open, setOpen] = useState<Open>(() => firstOpen(launch));
  const back = () => setOpen(null);
  useBackButton(open, back);
  const sample = open === "checks" ? null : open;
  useEffect(() => showInAddress(sample?.id ?? null), [sample]);

  useEffect(() => onAsked((id) => setOpen(find(id))), []);

  return (
    <Stack
      id={open === "checks" ? "checks" : (sample?.id ?? null)}
      onBack={back}
      menu={
        <Home
          launches={launches}
          onOpen={setOpen}
          onChecks={() => setOpen("checks")}
        />
      }
      render={(id) =>
        id === "checks" ? (
          <>
            <Header title="Module checks" onBack={back} />
            <Checks autorun={launch.checks} />
          </>
        ) : (
          <SampleScreen sample={find(id)!} onBack={back} />
        )
      }
    />
  );
}

function SampleScreen({
  sample,
  onBack,
}: {
  sample: Sample;
  onBack: () => void;
}) {
  return (
    <>
      <Header title={sample.title} modules={sample.modules} onBack={onBack} />
      {runsHere(sample) ? <sample.Screen /> : <Unavailable sample={sample} />}
    </>
  );
}

export default function App() {
  const launch = useLaunch();
  const dark = useColorScheme() === "dark";
  const { background } = useColors();

  // The system draws this color where the app does not, as while it rotates.
  useEffect(() => {
    SystemUi.setBackgroundColor(background);
  }, [background]);

  return (
    <SafeAreaProvider>
      <StatusBar barStyle={dark ? "light-content" : "dark-content"} />
      <SafeAreaView style={[styles.app, { backgroundColor: background }]}>
        {launch !== null && <Screens launch={launch} />}
      </SafeAreaView>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({ app: { flex: 1 } });
