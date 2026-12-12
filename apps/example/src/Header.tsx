import { Pressable, StyleSheet, View } from "react-native";

import { focus, Icon, Label, useColors } from "./ui";

/** The bar at the top of a sample, with a way back to the menu. */
export function Header({
  title,
  modules = [],
  onBack,
}: {
  title: string;
  /** The modules the screen uses, as their packages name them. */
  modules?: string[];
  onBack: () => void;
}) {
  const colors = useColors();
  return (
    <View style={[styles.header, { borderColor: colors.border }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Back to the menu"
        onPress={onBack}
        hitSlop={12}
        style={({ pressed, focused }) => [
          styles.back,
          { backgroundColor: colors.card, borderColor: colors.border },
          pressed && styles.pressed,
          focus(focused, colors),
        ]}
      >
        <Icon name="back" color={colors.text} size={20} />
      </Pressable>
      <View style={styles.titles}>
        <Label kind="title" numberOfLines={1}>
          {title}
        </Label>
        {modules.length > 0 && (
          <Label kind="muted" numberOfLines={1}>
            {modules.map((module) => `@crosstive/${module}`).join(", ")}
          </Label>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  back: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  pressed: { opacity: 0.6 },
  titles: { flex: 1 },
});
