import {
  useEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { Animated, Keyboard, Modal, StyleSheet } from "react-native";

import { WindowOverlay } from "../../utils/WindowOverlay";

export interface DialogWindowProps {
  visible: boolean;
  /** Runs when the person leaves with the back button. */
  onRequestClose: () => void;
  children: ReactNode;
}

const FADE = 200;

/** Fades in over the whole window, and out before it goes. */
function OverlayWindow({
  visible,
  children,
}: DialogWindowProps): ReactElement | null {
  const opacity = useRef(new Animated.Value(0)).current;
  const [drawn, setDrawn] = useState(visible);
  if (visible && !drawn) setDrawn(true);

  useEffect(() => {
    if (!drawn) return;
    // The dialog would open behind the keyboard of a field in use.
    if (visible) Keyboard.dismiss();
    const fade = Animated.timing(opacity, {
      duration: FADE,
      toValue: visible ? 1 : 0,
      useNativeDriver: true,
    });
    fade.start(({ finished }) => {
      if (finished && !visible) setDrawn(false);
    });
    return () => fade.stop();
  }, [drawn, opacity, visible]);

  if (!WindowOverlay || !drawn) return null;
  return (
    <WindowOverlay modal={visible}>
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          { opacity, pointerEvents: visible ? "auto" : "none" },
        ]}
      >
        {children}
      </Animated.View>
    </WindowOverlay>
  );
}

/**
 * The window of a dialog that any screen can open. iOS presents a `Modal` from
 * the screen it is rendered in, which fails while that screen shows a modal of
 * its own, so there the dialog is drawn above them all.
 */
export function DialogWindow(props: DialogWindowProps): ReactElement {
  if (WindowOverlay) return <OverlayWindow {...props} />;
  const { visible, onRequestClose, children } = props;
  return (
    <Modal
      animationType="fade"
      onRequestClose={onRequestClose}
      transparent
      visible={visible}
    >
      {children}
    </Modal>
  );
}
