import { useEffect, useState } from "react";
import { useColorScheme } from "react-native";

// iOS draws both themes for the app switcher when the app leaves the screen, and
// reports each. Waiting for the last one keeps the app from flashing.
const SETTLE_MS = 300;

export function useDebouncedColorScheme(): "light" | "dark" | null | undefined {
  const reported = useColorScheme();
  const [settled, setSettled] = useState(reported);

  useEffect(() => {
    const timer = setTimeout(() => setSettled(reported), SETTLE_MS);

    return () => clearTimeout(timer);
  }, [reported]);

  return settled;
}
