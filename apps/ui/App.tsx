import { useEffect, useState, type ReactElement } from "react";
import { Platform, Pressable, ScrollView, StatusBar, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";

import {
  Icon,
  Typography,
  UIProvider,
  useUI,
  type ThemeType,
} from "@crosstive/ui";
import { styled } from "@crosstive/ui/styled";

/** The examples of the package, which its docs pages show too. */
const files = require.context("../../packages/ui/examples", false, /\.tsx$/);
const names = files.keys().map((file) => file.slice(2, -".tsx".length));

/** The docs site opens one example: `index.html?theme=dark#Button`. */
const onWeb = Platform.OS === "web";
const hash = (): string => (onWeb ? window.location.hash.slice(1) : "");
const firstTheme = (): ThemeType | undefined => {
  if (!onWeb) return undefined;
  const theme = new URLSearchParams(window.location.search).get("theme");
  return theme === "dark" || theme === "light" ? theme : undefined;
};

const Screen = styled(SafeAreaView)`
  flex: 1;
  background-color: ${({ theme }) => theme.bg.basic};
`;

const Row = styled(Pressable)`
  flex-direction: row;
  align-items: center;
  gap: 8px;
  padding: 14px 20px;
`;

function Examples(): ReactElement {
  const { themeType, changeThemeType } = useUI();
  const [open, setOpen] = useState(hash);

  useEffect(() => {
    if (!onWeb) return;
    const onHash = (): void => setOpen(hash());
    // The page around the app says when the reader changes its theme.
    const onMessage = ({ data, origin }: MessageEvent): void => {
      if (origin !== window.location.origin) return;
      if (data?.theme === "dark" || data?.theme === "light") {
        changeThemeType(data.theme);
      }
    };
    window.addEventListener("hashchange", onHash);
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("hashchange", onHash);
      window.removeEventListener("message", onMessage);
    };
  }, [changeThemeType]);

  const Example = names.includes(open) ? files(`./${open}.tsx`).default : null;
  const framed = onWeb && window.parent !== window;

  return (
    <Screen>
      <StatusBar
        barStyle={themeType === "dark" ? "light-content" : "dark-content"}
      />
      {Example ? (
        <>
          {framed ? null : (
            <Row accessibilityRole="button" onPress={() => setOpen("")}>
              <Icon name="ArrowLeft" />
              <Typography.Heading5>{open}</Typography.Heading5>
            </Row>
          )}
          <View
            style={{
              alignSelf: "center",
              flex: 1,
              maxWidth: 480,
              padding: 20,
              width: "100%",
            }}
          >
            <Example />
          </View>
        </>
      ) : (
        <ScrollView>
          {names.map((name) => (
            <Row
              accessibilityRole="button"
              key={name}
              onPress={() => setOpen(name)}
            >
              <Typography.Body1>{name}</Typography.Body1>
            </Row>
          ))}
        </ScrollView>
      )}
    </Screen>
  );
}

export default function App(): ReactElement {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <UIProvider themeConfig={{ initialThemeType: firstTheme() }}>
          <Examples />
        </UIProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
