import { Stack } from "@crosstive/router";

export default function Layout() {
  return (
    <Stack>
      <Stack.Screen name="index" options={{ title: "Crosstive" }} />
    </Stack>
  );
}
