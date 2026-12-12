import { Router } from "@crosstive/router";

// Every file under app/ is a screen; app/_layout.tsx is their navigator.
export default function App() {
  return <Router routes={require.context("./app")} />;
}
