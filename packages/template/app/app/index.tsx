import { StyleSheet, Text, useColorScheme, View } from "react-native";

export default function Home() {
  const color = useColorScheme() === "dark" ? "white" : "black";
  return (
    <View style={styles.screen}>
      <Text style={[styles.title, { color }]}>Crosstive</Text>
      <Text style={{ color }}>
        Edit app/index.tsx, or add a file next to it for a new screen.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, padding: 24, gap: 8 },
  title: { fontSize: 24, fontWeight: "600" },
});
