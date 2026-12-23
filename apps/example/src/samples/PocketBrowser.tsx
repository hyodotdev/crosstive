import { useRef, useState } from "react";
import { StyleSheet, View } from "react-native";

import {
  type WebFailure,
  type WebFailureReason,
  type WebPage,
  WebView,
  type WebViewHandle,
  WebViews,
} from "@crosstive/web-views";

import {
  Button,
  content,
  Empty,
  Field,
  IconButton,
  type IconName,
  Label,
  Progress,
  useColors,
} from "../ui";

const REASONS: Record<WebFailureReason, string> = {
  offline: "You are offline.",
  "not-found": "No site has this address.",
  timeout: "The site took too long to answer.",
  insecure: "The connection to this site is not safe.",
  http: "The site has no such page.",
  stopped: "The page used too much memory.",
  other: "The page did not open.",
};

/** A small browser around one web view. */
export function PocketBrowser() {
  const colors = useColors();
  const view = useRef<WebViewHandle>(null);
  const [url, setUrl] = useState("https://crosstive.hyo.dev");
  const [visit, setVisit] = useState(0);
  const [typed, setTyped] = useState(url);
  const [page, setPage] = useState<WebPage | null>(null);
  const [failure, setFailure] = useState<WebFailure | null>(null);

  const button = (
    icon: IconName,
    label: string,
    onPress: () => void,
    isOn = true,
  ) => (
    <IconButton
      icon={icon}
      label={label}
      color={isOn ? colors.accent : colors.muted}
      onPress={onPress}
    />
  );

  const go = () => {
    const address = typed.includes("://") ? typed : `https://${typed}`;
    // The same `url` loads nothing again, so an address typed twice gets a new view.
    if (address === url) setVisit(visit + 1);
    setUrl(address);
  };

  return (
    <View style={[content, styles.fill]}>
      <Field
        value={typed}
        onChangeText={setTyped}
        onSubmitEditing={go}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        returnKeyType="go"
      />
      <View style={styles.bar}>
        {button(
          "back",
          "Back",
          () => view.current?.goBack(),
          page?.canGoBack ?? false,
        )}
        {button(
          "next",
          "Forward",
          () => view.current?.goForward(),
          page?.canGoForward ?? false,
        )}
        <Label kind="title" numberOfLines={1} style={styles.title}>
          {page?.title}
        </Label>
        {page?.isLoading
          ? button("stop", "Stop", () => view.current?.stop())
          : button("refresh", "Reload", () => view.current?.reload())}
      </View>
      <Progress
        value={page?.isLoading ? page.progress : 0}
        color={colors.accent}
      />
      <View style={styles.fill}>
        <WebView
          key={visit}
          ref={view}
          style={styles.page}
          url={url}
          goesBack
          pullToRefresh
          onChanged={(next) => {
            setPage(next);
            if (next.url) setTyped(next.url);
            // Going back can show the page before without loading it.
            setFailure((failed) =>
              next.isLoading || next.url !== failed?.url ? null : failed,
            );
          }}
          onFailed={(failed) => failed.reason !== "http" && setFailure(failed)}
          onLinkLeft={(link) => WebViews.openLink(link.url)}
        />
        {failure && (
          <View style={[StyleSheet.absoluteFill, styles.failed]}>
            <Empty
              icon="globe"
              color={colors.accent}
              title={REASONS[failure.reason]}
            >
              {typed}
            </Empty>
            <Button title="Try again" onPress={() => view.current?.reload()} />
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  bar: { flexDirection: "row", alignItems: "center", gap: 8 },
  title: { flex: 1 },
  page: { flex: 1, borderRadius: 16 },
  failed: { justifyContent: "center", gap: 16 },
});
