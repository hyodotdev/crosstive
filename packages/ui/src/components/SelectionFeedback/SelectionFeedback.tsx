import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ReactElement,
  type Ref,
} from "react";
import { Animated, Easing, Platform, type ViewProps } from "react-native";

import { useReduceMotion } from "../../hooks/useReduceMotion";

/** Ink must fit its stable target even at the top of the confirmation spring. */
export const SELECTION_FEEDBACK_PEAK_SCALE = 1.12;

export interface SelectionFeedbackProps extends Omit<ViewProps, "ref"> {
  /**
   * The value that is selected now, such as the selected id. The animation
   * plays when it changes to another value. The first render, an unchanged
   * value and a change to `undefined` stay still.
   */
  selection?: string | number;
  /**
   * `pulse` grows the content by 12% and lets it settle, for a mark that was
   * already there. `pop` starts it at 90% first, for a mark that appears with
   * the selection.
   */
  variant?: "pulse" | "pop";
  /**
   * Whether this instance plays. In a group where every item gets the same
   * `selection`, pass `true` only to the item that is selected now, so only
   * its content moves.
   */
  active?: boolean;
  /** `true` keeps the item still. `false` cannot override the system setting. */
  reducedMotion?: boolean;
  /** Gives `play`, to run the animation from an event handler. */
  ref?: Ref<SelectionFeedbackHandle>;
}

export interface SelectionFeedbackHandle {
  /**
   * Plays the animation once, for a confirmation that no change of
   * `selection` expresses. Call it from an event handler, never during
   * render. It does nothing while `active` is false or motion is reduced.
   */
  play: () => void;
}

/** Brief confirmation for a changed selection, inside a stable touch target. */
export function SelectionFeedback({
  selection,
  active = true,
  variant = "pulse",
  reducedMotion,
  style,
  children,
  ref,
  ...props
}: SelectionFeedbackProps): ReactElement {
  const previous = useRef(selection);
  const [scale] = useState(() => new Animated.Value(1));
  const systemReducedMotion = useReduceMotion();
  const still = !active || reducedMotion === true || systemReducedMotion;
  const play = useCallback(() => {
    scale.stopAnimation();
    if (still) {
      scale.setValue(1);
      return;
    }
    if (variant === "pop") scale.setValue(0.9);
    Animated.sequence([
      Animated.timing(scale, {
        toValue: SELECTION_FEEDBACK_PEAK_SCALE,
        duration: 100,
        easing: Easing.bezier(0.23, 1, 0.32, 1),
        useNativeDriver: Platform.OS !== "web",
      }),
      Animated.spring(scale, {
        toValue: 1,
        stiffness: 440,
        damping: 34,
        mass: 1,
        useNativeDriver: Platform.OS !== "web",
      }),
    ]).start();
  }, [scale, still, variant]);

  useImperativeHandle(ref, () => ({ play }), [play]);
  useEffect(() => {
    const changed = !Object.is(previous.current, selection);
    previous.current = selection;
    if (changed && selection !== undefined) play();
    else if (still) {
      scale.stopAnimation();
      scale.setValue(1);
    }
  }, [play, scale, selection, still]);
  useEffect(() => () => scale.stopAnimation(), [scale]);

  return (
    <Animated.View {...props} style={[style, { transform: [{ scale }] }]}>
      {children}
    </Animated.View>
  );
}
