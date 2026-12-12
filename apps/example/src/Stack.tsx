import { type ReactNode, useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  PanResponder,
  StyleSheet,
  useWindowDimensions,
  View,
} from "react-native";

import { platform } from "./platform";
import { useColors } from "./ui";

interface Layer {
  id: string;
  /** From 0, right of the screen, to 1, in place. */
  shown: Animated.Value;
}

const slide = (layer: Layer, toValue: 0 | 1, duration: number) =>
  Animated.timing(layer.shown, {
    toValue,
    duration,
    // A quick start and a long, soft stop, as the system's own navigation.
    easing: Easing.bezier(0.32, 0.72, 0, 1),
    useNativeDriver: platform !== "web",
  });

/** Where a drag to the right starts going back, from the left edge. */
const EDGE = 32;
/** Android and Apple TV have a way back of their own. */
const canDrag = platform === "ios" || platform === "web";

/**
 * Shows the screen `id` over the menu. A new one slides in from the right
 * while the one under it gives way, and `null` slides it out again, as does
 * a drag from the left edge. The menu stays where it was scrolled to.
 */
export function Stack({
  id,
  menu,
  render,
  onBack,
}: {
  id: string | null;
  menu: ReactNode;
  render: (id: string) => ReactNode;
  onBack: () => void;
}) {
  const { width } = useWindowDimensions();
  const { background } = useColors();
  const duration = useRef(420);
  // The screen the app opens with is in place at once.
  const [layers, setLayers] = useState<Layer[]>(() =>
    id === null ? [] : [{ id, shown: new Animated.Value(1) }],
  );
  const [moving, setMoving] = useState(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
      if (reduced) duration.current = 0;
    });
  }, []);

  const top = layers.at(-1);
  if (id !== null && id !== top?.id && !layers.some((one) => one.id === id)) {
    setLayers([...layers, { id, shown: new Animated.Value(0) }]);
    setMoving(true);
  }

  useEffect(() => {
    const current = layers.at(-1);
    if (current === undefined) return;
    setMoving(true);
    const move = slide(current, id === null ? 0 : 1, duration.current);
    move.start(({ finished }) => {
      if (!finished) return;
      setMoving(false);
      // What the screen covers is gone, or the screen itself is.
      setLayers(id === null ? [] : [current]);
    });
    return () => move.stop();
  }, [id, top?.id]);

  const latest = useRef({ top, width, onBack });
  latest.current = { top, width, onBack };
  const [drag] = useState(() => {
    const settle = (back: boolean) => {
      if (back) latest.current.onBack();
      else {
        slide(latest.current.top!, 1, duration.current).start(() =>
          setMoving(false),
        );
      }
    };
    return PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, { moveX, dx, dy }) =>
        canDrag &&
        latest.current.top !== undefined &&
        moveX - dx < EDGE &&
        dx > 8 &&
        dx > Math.abs(dy),
      onPanResponderGrant: () => setMoving(true),
      onPanResponderMove: (_, { dx }) =>
        latest.current.top!.shown.setValue(
          1 - Math.max(0, dx) / latest.current.width,
        ),
      onPanResponderRelease: (_, { dx, vx }) =>
        settle(dx > latest.current.width / 3 || vx > 0.5),
      onPanResponderTerminate: () => settle(false),
    });
  });

  /** How a layer gives way to the one that slides over it. */
  const under = (over: Layer | undefined) => ({
    // Out of reach of touches, the keyboard, and the TV remote once covered.
    display:
      over === undefined || moving ? ("flex" as const) : ("none" as const),
    shift: over
      ? over.shown.interpolate({
          inputRange: [0, 1],
          outputRange: [0, -width * 0.3],
        })
      : 0,
    shade: over
      ? over.shown.interpolate({ inputRange: [0, 1], outputRange: [0, 0.35] })
      : 0,
  });

  const draw = (key: string, content: ReactNode, index: number) => {
    const layer = layers[index];
    const { display, shift, shade } = under(layers[index + 1]);
    const slideIn = layer
      ? layer.shown.interpolate({ inputRange: [0, 1], outputRange: [width, 0] })
      : 0;
    return (
      <Animated.View
        key={key}
        style={[
          StyleSheet.absoluteFill,
          {
            display,
            backgroundColor: background,
            transform: [{ translateX: slideIn }, { translateX: shift }],
          },
        ]}
      >
        {content}
        <Animated.View
          style={[StyleSheet.absoluteFill, styles.shade, { opacity: shade }]}
        />
      </Animated.View>
    );
  };

  return (
    <View style={styles.stack} {...drag.panHandlers}>
      {draw("menu", menu, -1)}
      {layers.map((layer, index) => draw(layer.id, render(layer.id), index))}
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { flex: 1, overflow: "hidden" },
  shade: { backgroundColor: "#000000", pointerEvents: "none" },
});
