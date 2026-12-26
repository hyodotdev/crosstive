import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from "react";
import {
  Platform,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { FlashList, type FlashListRef } from "@shopify/flash-list";
import { GestureDetector, usePanGesture } from "react-native-gesture-handler";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useTheme } from "@crosstive/ui/styled";

import { useReduceMotion } from "../../hooks/useReduceMotion";
import { Icon } from "../Icon/Icon";
import { dropTop, shiftOf, targetOf, type Row } from "./order";

export interface ReorderableListItem<T> {
  /** The entry of `data` this row shows. */
  item: T;
  /** The position of the row in the list, counted from 0. */
  index: number;
  /**
   * The handle to place inside the row. A drag starts only from it, so the
   * other controls of the row keep working. It is `null` while the list is
   * `disabled`.
   */
  dragHandle: ReactElement | null;
}

export interface ReorderableListProps<T> {
  /**
   * The items, in the order the list shows them. The list does not keep an
   * order of its own: give back the list that `onReorder` reports.
   */
  data: T[];
  /**
   * A stable identity for an item, such as its id in your data. Do not build
   * it from the index: the key has to stay with the item when it moves.
   */
  keyExtractor: (item: T, index: number) => string;
  /**
   * The name of an item for assistive technology. A screen reader reads it
   * on the handle of the row, so use what the row shows as its title.
   */
  getItemLabel: (item: T) => string;
  /** Draws one row. Place the `dragHandle` it receives inside the row. */
  renderItem: (info: ReorderableListItem<T>) => ReactElement;
  /**
   * Called with the whole list in its new order when a drag ends in another
   * place, and when an item is moved one place from the keyboard or a screen
   * reader. Set it as `data` at once; save it afterwards, and set the earlier
   * order again if saving fails.
   */
  onReorder: (data: T[]) => void;
  /**
   * Removes the handles and stops reordering. The rows stay on screen and
   * the list still scrolls.
   */
  disabled?: boolean;
  /**
   * Anything outside `data` that the rows depend on, such as the id of the
   * selected row. The visible rows are drawn again when it changes.
   */
  extraData?: unknown;
  /**
   * Read by a screen reader after the name of a handle, to say how to move
   * the item. The default is an English sentence; pass a translation.
   */
  accessibilityHint?: string;
  /**
   * Identifies the list in tests. Each handle derives its own from it and the
   * key of its item: `reorderable-list-handle-42`.
   */
  testID?: string;
  /** Styles for each part: `container`, `content`, `item` and `handle`. */
  styles?: {
    /**
     * The view around the list. It fills its parent, so the parent needs a
     * bounded height.
     */
    container?: StyleProp<ViewStyle>;
    /** The scrolling content, for padding around all the rows. */
    content?: ViewStyle;
    /** The view the list wraps around each row. */
    item?: StyleProp<ViewStyle>;
    /** The touch area of a handle, 48 points wide and at least 48 tall. */
    handle?: StyleProp<ViewStyle>;
  };
  /**
   * Draws the inside of a handle in place of the six-dot icon. The touch
   * area around it, and what it reports to assistive technology, stay.
   */
  renderHandle?: (info: { item: T; index: number }) => ReactElement;
  /**
   * Called with `true` when a drag starts and `false` when it ends, for
   * example to hide a floating button during the drag. A move from the
   * keyboard or a screen reader does not call it.
   */
  onDragStateChange?: (dragging: boolean) => void;
  /** Called when the list is scrolled near its end. Load the next page here. */
  onEndReached?: () => void;
  /** Shown in place of the rows while `data` is empty. */
  ListEmptyComponent?: ReactElement;
}

/** A row in the hand: where it came from, and where it would land. */
interface Drag {
  /** The data the drag started with. Another array ends what it draws. */
  data: readonly unknown[];
  from: number;
  to: number;
  height: number;
}

/** Holds the drag outside React state, so a move renders only the rows it shifts. */
class DragStore {
  current: Drag | null = null;
  private readonly listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  set(drag: Drag | null): void {
    this.current = drag;
    for (const listener of this.listeners) listener();
  }
}

// Touch waits, so that a swipe over a handle still scrolls. A mouse does not.
const HOLD_MS = Platform.OS === "web" ? 0 : 220;
const SETTLE_MS = 180;
/** How near an edge the row has to be for the list to scroll, in points. */
const EDGE = 56;
/** The fastest scroll during a drag, in points per frame. */
const MAX_SPEED = 14;

/**
 * A long list whose rows are put in order by dragging their handles. Only the
 * rows on screen are mounted. It needs a `GestureHandlerRootView` above it.
 */
export function ReorderableList<T>({
  data,
  keyExtractor,
  getItemLabel,
  renderItem,
  onReorder,
  disabled = false,
  extraData,
  accessibilityHint = "Hold and drag to reorder. Adjust up or down to move one place.",
  testID = "reorderable-list",
  styles,
  renderHandle,
  onDragStateChange,
  onEndReached,
  ListEmptyComponent,
}: ReorderableListProps<T>): ReactElement {
  const listRef = useRef<FlashListRef<T>>(null);
  const [store] = useState(() => new DragStore());
  const reduceMotion = useReduceMotion();
  const viewport = useRef(0);
  const frame = useRef(0);
  const refused = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** How far the finger has moved since the drag started. */
  const moved = useRef(0);
  const start = useRef(0);
  /** The top of the floating row, from the top of the list. */
  const top = useSharedValue(0);

  // What a drag calls after it has started, when these may have changed.
  const latest = useRef({ data, disabled, onReorder, onDragStateChange });
  useEffect(() => {
    latest.current = { data, disabled, onReorder, onDragStateChange };
  });

  const rowAt = useCallback((index: number): Row | undefined => {
    const layout = listRef.current?.getLayout(index);
    return layout && { y: layout.y, height: layout.height };
  }, []);
  /** The top of the first row, from the top of the list as it is scrolled now. */
  const origin = useCallback((): number => {
    const list = listRef.current;
    return list
      ? list.getFirstItemOffset() - list.getAbsoluteLastScrollOffset()
      : 0;
  }, []);

  const stop = useCallback(() => {
    clearTimeout(refused.current);
    cancelAnimationFrame(frame.current);
    if (!store.current) return;
    store.set(null);
    latest.current.onDragStateChange?.(false);
  }, [store]);

  useEffect(
    () => () => {
      clearTimeout(refused.current);
      cancelAnimationFrame(frame.current);
    },
    [],
  );
  // The parent has the new order, or other data arrived during a drag. The
  // rows already ignore a drag of other data; this forgets it.
  useEffect(() => {
    if (store.current && store.current.data !== data) stop();
  }, [data, stop, store]);

  const follow = useCallback(() => {
    const drag = store.current;
    const list = listRef.current;
    if (!drag || !list) return;

    const y = start.current + moved.current;
    const fromEdge =
      y < EDGE
        ? y - EDGE
        : Math.max(0, y + drag.height - (viewport.current - EDGE));
    if (fromEdge) {
      const offset = list.getAbsoluteLastScrollOffset();
      const speed =
        Math.sign(fromEdge) *
        Math.min(MAX_SPEED, 1 + (Math.abs(fromEdge) / EDGE) * MAX_SPEED);
      const last = Math.max(
        0,
        list.getFirstItemOffset() +
          list.getChildContainerDimensions().height -
          viewport.current,
      );
      const next = Math.min(last, Math.max(0, offset + speed));
      if (next !== offset)
        list.scrollToOffset({ offset: next, animated: false });
    }

    const to = targetOf({
      top: y - origin(),
      height: drag.height,
      from: drag.from,
      to: drag.to,
      count: drag.data.length,
      rowAt,
    });
    if (to !== drag.to) store.set({ ...drag, to });
    frame.current = requestAnimationFrame(follow);
  }, [origin, rowAt, store]);

  const begin = useCallback(
    (index: number) => {
      const row = rowAt(index);
      if (!row || store.current || latest.current.disabled) return;
      start.current = origin() + row.y;
      moved.current = 0;
      top.set(start.current);
      store.set({
        data: latest.current.data,
        from: index,
        to: index,
        height: row.height,
      });
      latest.current.onDragStateChange?.(true);
      frame.current = requestAnimationFrame(follow);
    },
    [follow, origin, rowAt, store, top],
  );

  const move = useCallback(
    (distance: number) => {
      moved.current = distance;
      if (store.current) top.set(start.current + distance);
    },
    [store, top],
  );

  const commit = useCallback(() => {
    const drag = store.current;
    const { data: now, onReorder: report, disabled: off } = latest.current;
    if (!drag || drag.data !== now || off || drag.from === drag.to) {
      stop();
      return;
    }
    const next = [...now];
    next.splice(drag.to, 0, ...next.splice(drag.from, 1));
    report(next);
    // New data ends the drag above. Without it the order was not accepted.
    clearTimeout(refused.current);
    refused.current = setTimeout(stop, 100);
  }, [stop, store]);

  const end = useCallback(() => {
    cancelAnimationFrame(frame.current);
    const drag = store.current;
    if (!drag) return;
    const landing = origin() + dropTop(drag, rowAt);
    top.set(
      withTiming(landing, { duration: reduceMotion ? 0 : SETTLE_MS }, () => {
        scheduleOnRN(commit);
      }),
    );
  }, [commit, origin, reduceMotion, rowAt, store, top]);

  const positions = useMemo(
    () =>
      new Map(
        data.map((item, index) => [keyExtractor(item, index), index + 1]),
      ),
    [data, keyExtractor],
  );
  const step = (item: T, rowIndex: number, direction: -1 | 1): void => {
    if (disabled) return;
    const key = keyExtractor(item, rowIndex);
    const from = data.findIndex(
      (row, index) => keyExtractor(row, index) === key,
    );
    const to = from + direction;
    if (from < 0 || to < 0 || to >= data.length) return;
    const next = [...data];
    next.splice(from, 1);
    next.splice(to, 0, item);
    onReorder(next);
  };

  const gripOf = (item: T, index: number): ReactElement => (
    <Grip>{renderHandle?.({ item, index })}</Grip>
  );
  const handleOf = (item: T, index: number): ReactElement => {
    const position = positions.get(keyExtractor(item, index)) ?? index + 1;
    return (
      <DragHandle index={index} onBegin={begin} onEnd={end} onMove={move}>
        <View
          accessible
          focusable
          {...(Platform.OS === "web"
            ? {
                tabIndex: 0 as const,
                // The DOM KeyboardEvent; typed loosely because React
                // Native 0.88's ViewProps declares the native shape.
                onKeyDown: (event: {
                  key?: string;
                  preventDefault: () => void;
                }) => {
                  if (event.key !== "ArrowUp" && event.key !== "ArrowDown")
                    return;
                  event.preventDefault();
                  step(item, index, event.key === "ArrowUp" ? -1 : 1);
                },
              }
            : {})}
          accessibilityRole="adjustable"
          accessibilityLabel={getItemLabel(item)}
          accessibilityHint={accessibilityHint}
          // The aria props, unlike accessibilityValue, also reach the
          // web, where a slider needs aria-valuenow.
          aria-valuemax={data.length}
          aria-valuemin={1}
          aria-valuenow={position}
          // Without a text, iOS makes a share of the numbers: "133%".
          aria-valuetext={`${position} / ${data.length}`}
          accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
          onAccessibilityAction={({ nativeEvent }) => {
            if (nativeEvent.actionName === "increment") step(item, index, 1);
            if (nativeEvent.actionName === "decrement") step(item, index, -1);
          }}
          testID={`${testID}-handle-${keyExtractor(item, index)}`}
          style={[layout.handle, styles?.handle]}
        >
          {gripOf(item, index)}
        </View>
      </DragHandle>
    );
  };

  return (
    <View
      onLayout={(event) => {
        viewport.current = event.nativeEvent.layout.height;
      }}
      style={[layout.container, styles?.container]}
    >
      <FlashList
        ref={listRef}
        data={data}
        extraData={extraData}
        // A new order must not scroll to keep the former first row in place.
        maintainVisibleContentPosition={{ disabled: true }}
        // Stable keys also keep an editor in a row attached to its item.
        keyExtractor={keyExtractor}
        contentContainerStyle={styles?.content}
        onEndReached={onEndReached}
        ListEmptyComponent={ListEmptyComponent}
        // Without handles to focus, the list itself has to take the keyboard
        // on the web, or it cannot be scrolled without a pointer.
        {...(Platform.OS === "web" && disabled
          ? { tabIndex: 0 as const }
          : null)}
        testID={testID}
        renderItem={({ item, index }) => (
          <ShiftingRow
            data={data}
            index={index}
            still={reduceMotion}
            store={store}
            style={styles?.item}
          >
            {renderItem({
              item,
              index,
              dragHandle: disabled ? null : handleOf(item, index),
            })}
          </ShiftingRow>
        )}
      />
      <FloatingRow data={data} store={store} style={styles?.item} top={top}>
        {(index) =>
          renderItem({
            item: data[index],
            index,
            dragHandle: (
              <View style={[layout.handle, styles?.handle]}>
                {gripOf(data[index], index)}
              </View>
            ),
          })
        }
      </FloatingRow>
    </View>
  );
}

/** The inside of a handle: the six dots, or what the app draws instead. */
function Grip({ children }: { children?: ReactNode }): ReactNode {
  const theme = useTheme();

  return (
    children ?? (
      <Icon name="DotsSixVertical" size={22} color={theme.text.label} />
    )
  );
}

function DragHandle({
  index,
  onBegin,
  onMove,
  onEnd,
  children,
}: {
  index: number;
  onBegin: (index: number) => void;
  onMove: (distance: number) => void;
  onEnd: () => void;
  children: ReactNode;
}): ReactElement {
  const pan = usePanGesture({
    activateAfterLongPress: HOLD_MS || undefined,
    minDistance: HOLD_MS ? undefined : 1,
    runOnJS: true,
    onActivate: () => onBegin(index),
    onUpdate: (event) => onMove(event.translationY),
    onDeactivate: (event) => {
      // A finger can lift with the last of its movement not yet reported.
      onMove(event.translationY);
      onEnd();
    },
  });

  return <GestureDetector gesture={pan}>{children}</GestureDetector>;
}

/** The drag, while it is one of the data on screen. */
function useDrag<R>(
  store: DragStore,
  data: readonly unknown[],
  select: (drag: Drag | null) => R,
): R {
  const read = (): R =>
    select(store.current?.data === data ? store.current : null);

  return useSyncExternalStore(store.subscribe, read, read);
}

function ShiftingRow({
  data,
  index,
  still,
  store,
  style,
  children,
}: {
  data: readonly unknown[];
  index: number;
  still: boolean;
  store: DragStore;
  style: StyleProp<ViewStyle>;
  children: ReactNode;
}): ReactElement {
  const shift = useDrag(store, data, (drag) =>
    drag ? shiftOf(drag, index) : 0,
  );
  const lifted = useDrag(store, data, (drag) => drag?.from === index);
  const dragging = useDrag(store, data, (drag) => drag !== null);

  return (
    <Animated.View
      style={[
        style,
        {
          transform: [{ translateY: shift }],
          transitionProperty: "transform",
          // Rows jump back only when the new order puts them where they are.
          transitionDuration: dragging && !still ? 200 : 0,
        },
        dragging && layout.waiting,
        lifted && layout.lifted,
      ]}
    >
      {children}
    </Animated.View>
  );
}

/** A copy of the row in the hand, above the list, which may recycle the row. */
function FloatingRow({
  data,
  store,
  style,
  top,
  children,
}: {
  data: readonly unknown[];
  store: DragStore;
  style: StyleProp<ViewStyle>;
  top: SharedValue<number>;
  children: (index: number) => ReactNode;
}): ReactElement | null {
  const index = useDrag(store, data, (drag) => drag?.from ?? null);
  const position = useAnimatedStyle(() => ({
    transform: [{ translateY: top.get() }],
  }));
  if (index === null) return null;

  return (
    <Animated.View
      aria-hidden
      importantForAccessibility="no-hide-descendants"
      style={[style, layout.floating, position]}
    >
      {children(index)}
    </Animated.View>
  );
}

const layout = StyleSheet.create({
  container: { flex: 1, minHeight: 0, overflow: "hidden" },
  floating: {
    left: 0,
    pointerEvents: "none",
    position: "absolute",
    right: 0,
    top: 0,
  },
  handle: {
    width: 48,
    minHeight: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  // Kept in place: it holds the gesture, and the space the others move into.
  lifted: { opacity: 0 },
  waiting: { opacity: 0.8 },
});
