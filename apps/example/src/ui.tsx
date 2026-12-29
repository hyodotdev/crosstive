import type { ReactNode } from "react";
import {
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  View,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from "react-native";

const light = {
  background: "#FBFAF7",
  card: "#FFFFFF",
  text: "#1D1B18",
  muted: "#65605A",
  border: "#E4DFD6",
  accent: "#A83C0D",
  onAccent: "#FFFFFF",
  amber: "#93620A",
  green: "#0B7A55",
  red: "#C22A35",
  blue: "#14699C",
  violet: "#6A3FC4",
  teal: "#0A7784",
};

const dark: Colors = {
  background: "#131210",
  card: "#1C1A17",
  text: "#EBE7DF",
  muted: "#A39D94",
  border: "#322E29",
  accent: "#F08A4B",
  onAccent: "#1D1B18",
  amber: "#E3B34F",
  green: "#58C79B",
  red: "#F58A8A",
  blue: "#74BDEA",
  violet: "#B59AF2",
  teal: "#5CC5CF",
};

export type Colors = typeof light;
export type Tint = "amber" | "green" | "red" | "blue" | "violet" | "teal";

/** The colors every screen shares, for the system's light or dark setting. */
export function useColors(): Colors {
  return useColorScheme() === "dark" ? dark : light;
}

/** A color at 14%, behind an icon or text of the same color. */
export const soft = (color: string) => `${color}24`;

/** On a TV, where the remote moves focus, the focused control is outlined. */
export function focus(focused: boolean, colors: Colors): ViewStyle | null {
  return Platform.isTV && focused
    ? { outlineWidth: 3, outlineOffset: 2, outlineColor: colors.accent }
    : null;
}

const mono = Platform.select({ ios: "Menlo", default: "monospace" });

const kinds = StyleSheet.create({
  display: { fontSize: 34, fontWeight: "700", letterSpacing: -0.8 },
  heading: { fontSize: 20, fontWeight: "700", letterSpacing: -0.3 },
  title: { fontSize: 16, fontWeight: "600" },
  body: { fontSize: 15, lineHeight: 22 },
  muted: { fontSize: 13, lineHeight: 19 },
  mono: { fontSize: 13, lineHeight: 20, fontFamily: mono },
});

/** Text in one of the app's few sizes. */
export function Label({
  kind = "body",
  color,
  style,
  ...rest
}: TextProps & { kind?: keyof typeof kinds; color?: string }) {
  const colors = useColors();
  const ink = color ?? (kind === "muted" ? colors.muted : colors.text);
  return <Text {...rest} style={[kinds[kind], { color: ink }, style]} />;
}

const icons = {
  agenda: require("../assets/icons/agenda.png"),
  back: require("../assets/icons/back.png"),
  bell: require("../assets/icons/bell.png"),
  browser: require("../assets/icons/browser.png"),
  calendar: require("../assets/icons/calendar.png"),
  camera: require("../assets/icons/camera.png"),
  check: require("../assets/icons/check.png"),
  clipboard: require("../assets/icons/clipboard.png"),
  clock: require("../assets/icons/clock.png"),
  compress: require("../assets/icons/compress.png"),
  crop: require("../assets/icons/crop.png"),
  download: require("../assets/icons/download.png"),
  drop: require("../assets/icons/drop.png"),
  expand: require("../assets/icons/expand.png"),
  flip: require("../assets/icons/flip.png"),
  film: require("../assets/icons/film.png"),
  flame: require("../assets/icons/flame.png"),
  folder: require("../assets/icons/folder.png"),
  forward: require("../assets/icons/forward.png"),
  globe: require("../assets/icons/globe.png"),
  hash: require("../assets/icons/hash.png"),
  image: require("../assets/icons/image.png"),
  key: require("../assets/icons/key.png"),
  level: require("../assets/icons/level.png"),
  lock: require("../assets/icons/lock.png"),
  megaphone: require("../assets/icons/megaphone.png"),
  microphone: require("../assets/icons/microphone.png"),
  next: require("../assets/icons/next.png"),
  moon: require("../assets/icons/moon.png"),
  note: require("../assets/icons/note.png"),
  pause: require("../assets/icons/pause.png"),
  people: require("../assets/icons/people.png"),
  person: require("../assets/icons/person.png"),
  phone: require("../assets/icons/phone.png"),
  photos: require("../assets/icons/photos.png"),
  pin: require("../assets/icons/pin.png"),
  play: require("../assets/icons/play.png"),
  plus: require("../assets/icons/plus.png"),
  printer: require("../assets/icons/printer.png"),
  qr: require("../assets/icons/qr.png"),
  receipt: require("../assets/icons/receipt.png"),
  refresh: require("../assets/icons/refresh.png"),
  rewind: require("../assets/icons/rewind.png"),
  rotate: require("../assets/icons/rotate.png"),
  shield: require("../assets/icons/shield.png"),
  sparkle: require("../assets/icons/sparkle.png"),
  speaker: require("../assets/icons/speaker.png"),
  star: require("../assets/icons/star.png"),
  stop: require("../assets/icons/stop.png"),
  ticket: require("../assets/icons/ticket.png"),
  trash: require("../assets/icons/trash.png"),
  upload: require("../assets/icons/upload.png"),
  vibrate: require("../assets/icons/vibrate.png"),
  wifi: require("../assets/icons/wifi.png"),
  window: require("../assets/icons/window.png"),
};

export type IconName = keyof typeof icons;

/** A line icon in `color`; the pictures in `assets/icons` are black. */
export function Icon({
  name,
  color,
  size = 22,
}: {
  name: IconName;
  color: string;
  size?: number;
}) {
  return (
    <Image
      source={icons[name]}
      tintColor={color}
      style={{ width: size, height: size }}
    />
  );
}

/** An icon on a rounded square of its own color. */
export function IconTile({ name, color }: { name: IconName; color: string }) {
  return (
    <View style={[styles.iconTile, { backgroundColor: soft(color) }]}>
      <Icon name={name} color={color} />
    </View>
  );
}

/** Keeps a list readable on a wide screen. */
export const content: ViewStyle = {
  width: "100%",
  maxWidth: Platform.isTV ? 1200 : 680,
  alignSelf: "center",
  padding: 16,
  paddingBottom: 40,
  gap: 14,
};

/** A scrolling screen. */
export function Screen({ children }: { children: ReactNode }) {
  return (
    <ScrollView
      contentContainerStyle={content}
      keyboardShouldPersistTaps="handled"
    >
      {children}
    </ScrollView>
  );
}

export function Card({
  children,
  style,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const colors = useColors();
  return (
    <View
      style={[
        styles.card,
        { backgroundColor: colors.card, borderColor: colors.border },
        style,
      ]}
    >
      {children}
    </View>
  );
}

export function Button({
  title,
  onPress,
  icon,
  quiet = false,
  disabled = false,
  style,
}: {
  title: string;
  onPress: () => void;
  icon?: IconName;
  /** For an action beside a screen's main one. */
  quiet?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const colors = useColors();
  const ink = quiet ? colors.accent : colors.onAccent;
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed, focused }) => [
        styles.button,
        { backgroundColor: quiet ? soft(colors.accent) : colors.accent },
        { opacity: disabled ? 0.4 : pressed ? 0.75 : 1 },
        focus(focused, colors),
        style,
      ]}
    >
      {icon && <Icon name={icon} color={ink} size={18} />}
      <Label kind="title" color={ink}>
        {title}
      </Label>
    </Pressable>
  );
}

/** A round button that shows only its icon. `label` names it for a reader. */
export function IconButton({
  icon,
  label,
  color,
  onPress,
}: {
  icon: IconName;
  label: string;
  color: string;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed, focused }) => [
        styles.iconButton,
        { backgroundColor: soft(color), opacity: pressed ? 0.6 : 1 },
        focus(focused, colors),
      ]}
    >
      <Icon name={icon} color={color} size={18} />
    </Pressable>
  );
}

/** A choice of one of a few options. */
export function Segmented<Option extends string | number>({
  options,
  value,
  onChange,
  labelOf = String,
}: {
  options: readonly Option[];
  value: Option;
  onChange: (option: Option) => void;
  labelOf?: (option: Option) => string;
}) {
  const colors = useColors();
  return (
    <View style={[styles.segmented, { backgroundColor: colors.border }]}>
      {options.map((option) => {
        const selected = option === value;
        return (
          <Pressable
            key={option}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            onPress={() => onChange(option)}
            style={({ focused }) => [
              styles.segment,
              selected && { backgroundColor: colors.card },
              focus(focused, colors),
            ]}
          >
            <Label
              kind="muted"
              color={selected ? colors.text : colors.muted}
              style={styles.segmentText}
            >
              {labelOf(option)}
            </Label>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Field({ style, ...rest }: TextInputProps) {
  const colors = useColors();
  return (
    <TextInput
      placeholderTextColor={colors.muted}
      {...rest}
      style={[
        styles.field,
        {
          color: colors.text,
          borderColor: colors.border,
          backgroundColor: colors.background,
        },
        style,
      ]}
    />
  );
}

/** A name and its value on one line. */
export function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Label color={useColors().muted}>{label}</Label>
      <Label selectable style={styles.value}>
        {value}
      </Label>
    </View>
  );
}

/** Something that is on or off. */
export function Toggle({
  label,
  value,
  onChange,
}: {
  label: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityState={{ checked: value }}
      accessibilityLabel={label}
      onPress={() => onChange(!value)}
      style={({ focused }) => [styles.toggle, focus(focused, colors)]}
    >
      <Label style={styles.toggleLabel}>{label}</Label>
      <View
        style={[
          styles.switch,
          { backgroundColor: value ? colors.accent : colors.border },
        ]}
      >
        <View style={[styles.knob, value && styles.knobOn]} />
      </View>
    </Pressable>
  );
}

/** How much of something there is, from 0 to 1. */
export function Progress({ value, color }: { value: number; color: string }) {
  const part = Math.min(1, Math.max(0, value));
  return (
    <View style={[styles.track, { backgroundColor: soft(color) }]}>
      <View
        style={[
          styles.part,
          { width: `${part * 100}%`, backgroundColor: color },
        ]}
      />
    </View>
  );
}

/** A small label, such as the package a sample uses. */
export function Chip({ label, color }: { label: string; color: string }) {
  return (
    <View style={[styles.chip, { backgroundColor: soft(color) }]}>
      <Label style={styles.chipText} color={color}>
        {label}
      </Label>
    </View>
  );
}

/** What a screen shows when it has nothing to list. */
export function Empty({
  icon,
  color,
  title,
  children,
}: {
  icon: IconName;
  color: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <View style={styles.empty}>
      <IconTile name={icon} color={color} />
      <Label kind="title">{title}</Label>
      <Label kind="muted" style={styles.centered}>
        {children}
      </Label>
    </View>
  );
}

/** `75000` → `1:15`. */
export function clock(milliseconds: number): string {
  const whole = Math.max(0, Math.floor(milliseconds / 1000));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** `1500` → `1.5 kB`. */
export function bytes(count: number): string {
  if (count < 1000) return `${count} B`;
  return count < 1_000_000
    ? `${(count / 1000).toFixed(1)} kB`
    : `${(count / 1_000_000).toFixed(1)} MB`;
}

const tabular: TextStyle = { fontVariant: ["tabular-nums"] };

const styles = StyleSheet.create({
  iconTile: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  card: { borderRadius: 18, borderWidth: 1, padding: 18, gap: 12 },
  button: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    minHeight: 48,
    paddingHorizontal: 18,
    borderRadius: 14,
  },
  iconButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  segmented: { flexDirection: "row", borderRadius: 12, padding: 3 },
  segment: {
    flex: 1,
    minHeight: 36,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  segmentText: { fontWeight: "600" },
  field: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    fontSize: 16,
  },
  row: { flexDirection: "row", justifyContent: "space-between", gap: 16 },
  value: {
    flexShrink: 1,
    minWidth: 0, // A browser otherwise keeps the width of a long word.
    textAlign: "right",
    fontWeight: "500",
    ...tabular,
  },
  toggle: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
    minHeight: 36,
    borderRadius: 8,
  },
  toggleLabel: { flexShrink: 1 },
  switch: { width: 48, height: 28, borderRadius: 14, padding: 3 },
  knob: { width: 22, height: 22, borderRadius: 11, backgroundColor: "#FFFFFF" },
  knobOn: { marginLeft: 20 },
  track: { height: 6, borderRadius: 3, overflow: "hidden" },
  part: { height: 6, borderRadius: 3 },
  chip: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  chipText: { fontSize: 12, lineHeight: 17, fontWeight: "600" },
  empty: { alignItems: "center", gap: 10, padding: 32 },
  centered: { textAlign: "center", maxWidth: 340 },
});
