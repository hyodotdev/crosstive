import { DarkTheme, DefaultTheme, Router } from "@crosstive/router";
import { StatusBar, useColorScheme } from "react-native";

// Every file under app/ is a screen; app/_layout.tsx is their navigator.
export default function App() {
  const dark = useColorScheme() === "dark";
  return (
    <>
      <StatusBar barStyle={dark ? "light-content" : "dark-content"} />
      <Router
        routes={require.context("./app")}
        theme={dark ? DarkTheme : DefaultTheme}
      />
    </>
  );
}
