import { useState } from "react";
import { StyleSheet, View } from "react-native";

import {
  GoogleMobileAdsError,
  type GoogleMobileAdsErrorCode,
  BannerAd,
  type ConsentState,
  type FullScreenFormat,
  GoogleMobileAds,
  NativeAd,
  type NativeAdLayout,
} from "@crosstive/google-mobile-ads";

import { platform } from "../platform";
import {
  Button,
  Card,
  Empty,
  Label,
  Row,
  Screen,
  Segmented,
  useColors,
} from "../ui";

/** Google's test units, which always have an ad and earn nothing. */
const unit = (ios: string, android: string) =>
  `ca-app-pub-3940256099942544/${platform === "ios" ? ios : android}`;
const UNITS = {
  banner: unit("2435281174", "9214589741"),
  picture: unit("3986624511", "2247696110"),
  video: unit("2521693316", "1044960115"),
  interstitial: unit("4411468910", "1033173712"),
  rewarded: unit("1712485313", "5224354917"),
};

const LAYOUTS: NativeAdLayout[] = ["small", "medium", "row", "card"];
const KINDS: ("picture" | "video")[] = ["picture", "video"];

const REASONS: Partial<Record<GoogleMobileAdsErrorCode, string>> = {
  "not-configured": "The app sets no AdMob app ID.",
  busy: "Another ad is on the screen.",
  "not-loaded": "The ad is gone. Try again.",
  "load-failed": "No ad arrived. Is the device online?",
  failed: "Google could not show it.",
};

function explain(error: unknown): string {
  if (!(error instanceof GoogleMobileAdsError)) {
    throw error;
  }
  return REASONS[error.code] ?? error.message;
}

/** Asks for consent where the law wants it, then starts the SDK. */
async function start(): Promise<ConsentState> {
  await GoogleMobileAds.updateConsent();
  const consent = await GoogleMobileAds.showConsentForm();
  if (consent.canRequestAds) {
    await GoogleMobileAds.start();
  }
  return consent;
}

/** A banner and a native ad, each as high as the ad that arrived. */
function InTheScreen() {
  const colors = useColors();
  const [bannerHeight, setBannerHeight] = useState(0);
  const [layout, setLayout] = useState<NativeAdLayout>("card");
  const [kind, setKind] = useState(KINDS[0]);
  const [nativeHeight, setNativeHeight] = useState(0);
  const [message, setMessage] = useState<string | null>(null);
  return (
    <>
      <Card>
        <Label kind="title">Banner</Label>
        <BannerAd
          unitId={UNITS.banner}
          onLoaded={({ height }) => setBannerHeight(height)}
          onFailed={(failure) => setMessage(failure.message)}
          style={{ height: bannerHeight || 1 }}
        />
      </Card>
      <Card>
        <Label kind="title">Native, in the app's colors</Label>
        <Segmented options={LAYOUTS} value={layout} onChange={setLayout} />
        <Segmented options={KINDS} value={kind} onChange={setKind} />
        <NativeAd
          unitId={UNITS[kind]}
          layout={layout}
          backgroundColor={colors.card}
          headlineColor={colors.text}
          bodyColor={colors.muted}
          buttonColor={colors.accent}
          buttonTextColor={colors.onAccent}
          cornerRadius={12}
          onLoaded={({ height }) => setNativeHeight(height)}
          onFailed={(failure) => setMessage(failure.message)}
          // It needs a height to load; `onLoaded` tells the right one.
          style={{ height: nativeHeight || 1 }}
        />
      </Card>
      {message !== null && <Label kind="muted">{message}</Label>}
    </>
  );
}

/** Two ads that cover the app: one between screens, one for a reward. */
function FullScreen() {
  const [coins, setCoins] = useState(0);
  const [loading, setLoading] = useState<FullScreenFormat | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const show = async (format: "interstitial" | "rewarded") => {
    setLoading(format);
    setMessage(null);
    try {
      await GoogleMobileAds.load(format, UNITS[format]);
      const reward = await GoogleMobileAds.show(UNITS[format]);
      if (reward !== null) {
        setCoins((all) => all + reward.amount);
      } else if (format === "rewarded") {
        setMessage("You closed the ad before it paid.");
      }
    } catch (error) {
      setMessage(explain(error));
    } finally {
      setLoading(null);
    }
  };

  return (
    <Card>
      <Label kind="title">Over the app</Label>
      <Row label="Coins earned" value={String(coins)} />
      <View style={styles.buttons}>
        <Button
          quiet
          title={loading === "interstitial" ? "Loading…" : "Next level"}
          onPress={() => show("interstitial")}
          disabled={loading !== null}
          style={styles.button}
        />
        <Button
          title={loading === "rewarded" ? "Loading…" : "Earn coins"}
          onPress={() => show("rewarded")}
          disabled={loading !== null}
          style={styles.button}
        />
      </View>
      {message !== null && <Label kind="muted">{message}</Label>}
    </Card>
  );
}

/** Google's test ads in every shape, after the question of consent. */
export function Ads() {
  const colors = useColors();
  const [consent, setConsent] = useState<ConsentState | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const begin = async () => {
    setMessage("Asking Google…");
    try {
      const answer = await start();
      setConsent(answer);
      setMessage(answer.canRequestAds ? null : "No ads without your consent.");
    } catch (error) {
      setMessage(explain(error));
    }
  };

  const change = async () => {
    try {
      setConsent(await GoogleMobileAds.showPrivacyOptions());
    } catch (error) {
      setMessage(explain(error));
    }
  };

  return (
    <Screen>
      {consent?.canRequestAds ? (
        <>
          <InTheScreen />
          <FullScreen />
        </>
      ) : (
        <>
          <Empty icon="megaphone" color={colors.teal} title="Google's test ads">
            {message ??
              "They earn nothing. In some countries Google first asks for your consent."}
          </Empty>
          <Button title="Show the ads" onPress={begin} />
        </>
      )}
      {consent?.privacyOptionsRequired && (
        <Button quiet icon="shield" title="Privacy settings" onPress={change} />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  buttons: { flexDirection: "row", gap: 10 },
  button: { flex: 1 },
});
