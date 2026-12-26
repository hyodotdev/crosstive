import {
  useCallback,
  useImperativeHandle,
  useRef,
  useState,
  type ReactElement,
  type Ref,
} from "react";
import {
  ActionSheetIOS,
  Keyboard,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "@crosstive/ui/styled";

import { useReduceMotion } from "../../hooks/useReduceMotion";
import { Typography } from "../Typography/Typography";

export type ActionSheetItem = {
  /** The action as it reads in the sheet. */
  text: string;
  /** Called once the sheet has closed, so it can open something else. */
  onPress?: () => void;
  /** Shows the action in the danger color, for deleting and the like. */
  destructive?: boolean;
  /** Keeps the action in the sheet, dimmed, and stops it being chosen. */
  disabled?: boolean;
};

export type ActionSheetOptions = {
  /** What the actions are about. */
  title?: string;
  /** A sentence under the title. */
  message?: string;
  /** The actions, in the order the sheet lists them. */
  items: ActionSheetItem[];
  /** The text of the row that closes the sheet. It is `Cancel` by default. */
  cancelText?: string;
  /** Called when the sheet closes without an action. */
  onCancel?: () => void;
};

export type ActionSheetContext = {
  /**
   * Shows the actions: in the system's own sheet on iOS, and in one drawn in
   * the colors of the theme on Android and the web. Does nothing without items.
   */
  open(options: ActionSheetOptions): void;
};

export type ActionSheetProps = {
  /** Whether the dark theme is on, which the system sheet has to be told. */
  dark: boolean;
  ref?: Ref<ActionSheetContext>;
};

function openSystemSheet(options: ActionSheetOptions, dark: boolean): void {
  const { items, title, message, cancelText = "Cancel", onCancel } = options;
  const indexes = (matches: (item: ActionSheetItem) => boolean | undefined) =>
    items.flatMap((item, index) => (matches(item) ? [index] : []));

  ActionSheetIOS.showActionSheetWithOptions(
    {
      title,
      message,
      options: [...items.map((item) => item.text), cancelText],
      cancelButtonIndex: items.length,
      destructiveButtonIndex: indexes((item) => item.destructive),
      disabledButtonIndices: indexes((item) => item.disabled),
      userInterfaceStyle: dark ? "dark" : "light",
    },
    (index) => {
      const item = items[index];
      if (item) item.onPress?.();
      else onCancel?.();
    },
  );
}

/** The sheet behind `useUI().actionSheet`. `UIProvider` draws it. */
export function ActionSheet({ dark, ref }: ActionSheetProps): ReactElement {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const reduceMotion = useReduceMotion();
  const [options, setOptions] = useState<ActionSheetOptions | null>(null);
  const [visible, setVisible] = useState(false);
  const closing = useRef(false);

  const open = useCallback(
    (next: ActionSheetOptions) => {
      if (!next?.items?.length) return;
      Keyboard.dismiss();
      if (Platform.OS === "ios") {
        openSystemSheet(next, dark);
        return;
      }
      closing.current = false;
      setOptions(next);
      setVisible(true);
    },
    [dark],
  );

  useImperativeHandle(ref, () => ({ open }), [open]);

  const close = (then?: () => void): void => {
    // A second press while the sheet leaves must not run a second action.
    if (closing.current) return;
    closing.current = true;
    setVisible(false);
    // After the commit that hides the modal, so the action can show another.
    if (then) setTimeout(then, 0);
  };
  const cancel = (): void => close(options?.onCancel);

  return (
    <Modal
      animationType={reduceMotion ? "none" : "fade"}
      navigationBarTranslucent
      onRequestClose={cancel}
      statusBarTranslucent
      transparent
      visible={visible}
    >
      <Pressable
        accessible={false}
        focusable={false}
        onPress={cancel}
        style={[StyleSheet.absoluteFill, styles.backdrop]}
        tabIndex={-1}
        testID="action-sheet-backdrop"
      />
      <View pointerEvents="box-none" style={styles.bottom}>
        <View
          accessibilityViewIsModal
          aria-label={options?.title}
          role="menu"
          style={[
            styles.sheet,
            {
              backgroundColor: theme.bg.basic,
              maxHeight: height * 0.8,
              paddingBottom: insets.bottom + 8,
            },
          ]}
          testID="action-sheet"
        >
          {options?.title || options?.message ? (
            <View style={styles.header}>
              {options.title ? (
                <Typography.Heading5>{options.title}</Typography.Heading5>
              ) : null}
              {options.message ? (
                <Typography.Body3 style={{ color: theme.text.label }}>
                  {options.message}
                </Typography.Body3>
              ) : null}
            </View>
          ) : null}
          <ScrollView bounces={false} style={styles.items}>
            {options?.items.map((item, index) => (
              <Row
                key={`${index}-${item.text}`}
                color={
                  item.disabled
                    ? theme.text.disabled
                    : item.destructive
                      ? theme.role.danger
                      : theme.text.basic
                }
                disabled={item.disabled}
                onPress={() => close(item.onPress)}
                testID={`action-sheet-item-${index}`}
                text={item.text}
              />
            ))}
          </ScrollView>
          <View
            style={[styles.divider, { backgroundColor: theme.role.border }]}
          />
          <Row
            color={theme.text.label}
            onPress={cancel}
            testID="action-sheet-cancel"
            text={options?.cancelText ?? "Cancel"}
          />
        </View>
      </View>
    </Modal>
  );
}

function Row({
  color,
  disabled = false,
  onPress,
  testID,
  text,
}: {
  color: string;
  disabled?: boolean;
  onPress: () => void;
  testID: string;
  text: string;
}): ReactElement {
  const theme = useTheme();

  return (
    <Pressable
      accessibilityLabel={text}
      accessibilityRole="menuitem"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        pressed && { backgroundColor: theme.role.underlay },
      ]}
      testID={testID}
    >
      <Typography.Body1 style={{ color }}>{text}</Typography.Body1>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: "rgba(0, 0, 0, 0.4)" },
  bottom: { alignItems: "center", flex: 1, justifyContent: "flex-end" },
  divider: { height: StyleSheet.hairlineWidth, marginVertical: 4 },
  header: { gap: 4, paddingBottom: 8, paddingHorizontal: 20, paddingTop: 12 },
  items: { flexGrow: 0, flexShrink: 1 },
  row: {
    justifyContent: "center",
    minHeight: 52,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  sheet: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    maxWidth: 640,
    overflow: "hidden",
    paddingTop: 8,
    width: "100%",
  },
});
