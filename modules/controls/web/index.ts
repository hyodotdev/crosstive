// The Controls module on the web: the browser's own fields, and a menu in a popover.

import {
  createElement,
  useId,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
  type TouchEvent,
} from 'react';
import type {WebView} from 'crosstive/src/web';

import type {
  MenuAreaEvents,
  MenuAreaHandle,
  MenuAreaProps,
  MenuItem,
  PickerEvents,
  PickerHandle,
  PickerProps,
  SegmentedControlEvents,
  SegmentedControlHandle,
  SegmentedControlProps,
  SliderEvents,
  SliderHandle,
  SliderProps,
} from '../src';

// React Native for Web sets no font a field could inherit.
const FONT = '15px system-ui, sans-serif';
const FILL: CSSProperties = {width: '100%', height: '100%', margin: 0, boxSizing: 'border-box'};
const LINE = 'light-dark(rgb(0 0 0 / 0.15), rgb(255 255 255 / 0.2))';

/** How long a touch opens a menu, in milliseconds, as on iOS. */
const LONG_TOUCH = 500;

type Field<T> = {currentTarget: T};

export const Slider: WebView<SliderProps, SliderEvents, SliderHandle> = (props) => {
  const {value, minimum, maximum, step, color, enabled, label, onChanged, onFinished} = props;
  const isMoved = useRef(false);
  const finish = ({currentTarget}: Field<HTMLInputElement>) => {
    isMoved.current = false;
    onFinished?.({value: currentTarget.valueAsNumber});
  };
  return createElement('input', {
    type: 'range',
    value,
    min: minimum ?? 0,
    max: maximum ?? 1,
    step: step ?? 'any',
    disabled: enabled === false,
    'aria-label': label ?? undefined,
    onChange: ({currentTarget}: Field<HTMLInputElement>) => {
      isMoved.current = true;
      onChanged?.({value: currentTarget.valueAsNumber});
    },
    onPointerUp: finish,
    // Tab and other keys do not move it.
    onKeyUp: (field: Field<HTMLInputElement>) => isMoved.current && finish(field),
    style: {...FILL, accentColor: color ?? undefined},
  });
};

export const SegmentedControl: WebView<
  SegmentedControlProps,
  SegmentedControlEvents,
  SegmentedControlHandle
> = ({options, selected, color, enabled, onChanged}) => {
  const name = useId();
  /** The option the keyboard is on. */
  const [focused, setFocused] = useState<string | null>(null);
  return createElement(
    'div',
    {
      role: 'radiogroup',
      style: {
        ...FILL,
        display: 'flex',
        padding: 2,
        gap: 2,
        borderRadius: 9,
        font: FONT,
        background: 'light-dark(rgb(118 118 128 / 0.12), rgb(118 118 128 / 0.24))',
        opacity: enabled === false ? 0.4 : 1,
      },
    },
    ...options.map(({id, title}) => {
      const on = id === selected;
      return createElement(
        'label',
        {
          key: id,
          style: {
            flex: 1,
            minWidth: 0,
            position: 'relative',
            display: 'grid',
            placeItems: 'center',
            borderRadius: 7,
            outline: id === focused ? 'auto' : 'none',
            cursor: enabled === false ? 'default' : 'pointer',
            background: on ? (color ?? 'light-dark(#fff, #636366)') : 'transparent',
            boxShadow: on ? '0 1px 3px rgb(0 0 0 / 0.2)' : 'none',
            color: on && color ? readableText(color) : 'light-dark(#000, #fff)',
          },
        },
        // The field stays in the page for the keyboard and for screen readers.
        createElement('input', {
          type: 'radio',
          name,
          checked: on,
          disabled: enabled === false,
          onChange: () => onChanged?.({id}),
          onFocus: ({currentTarget}: Field<HTMLInputElement>) =>
            setFocused(currentTarget.matches(':focus-visible') ? id : null),
          onBlur: () => setFocused(null),
          style: {...FILL, position: 'absolute', inset: 0, opacity: 0, cursor: 'inherit'},
        }),
        createElement(
          'span',
          {style: {maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap'}},
          title,
        ),
      );
    }),
  );
};

/** Black or white, whichever is easier to read on `color`, a `#RRGGBB`. */
function readableText(color: string): string {
  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((at) => parseInt(color.slice(at, at + 2), 16));
  return 0.299 * red + 0.587 * green + 0.114 * blue > 153 ? '#000' : '#fff';
}

export const Picker: WebView<PickerProps, PickerEvents, PickerHandle> = ({
  options,
  selected,
  placeholder,
  enabled,
  label,
  onChanged,
}) => {
  const known = options.some(({id}) => id === selected);
  return createElement(
    'select',
    {
      value: known && selected ? selected : '',
      disabled: enabled === false,
      'aria-label': label ?? undefined,
      onChange: ({currentTarget}: Field<HTMLSelectElement>) => onChanged?.({id: currentTarget.value}),
      style: {...FILL, padding: '0 8px', font: FONT, borderRadius: 8, border: `1px solid ${LINE}`},
    },
    !known && createElement('option', {key: '', value: '', disabled: true}, placeholder ?? ''),
    ...options.map(({id, title}) => createElement('option', {key: `id:${id}`, value: id}, title)),
  );
};

export const MenuArea: WebView<MenuAreaProps, MenuAreaEvents, MenuAreaHandle> = ({
  items,
  title,
  longPress,
  label,
  onChosen,
}) => {
  const menu = useRef<HTMLDivElement>(null);
  /** When the finger came down. */
  const touched = useRef(0);
  const open = (event: MouseEvent<HTMLElement> | TouchEvent<HTMLElement>) => {
    event.preventDefault();
    show(event.currentTarget);
  };
  // macOS and Linux tell of the right button when it goes down. Letting it go would close the menu.
  const openOnRelease = (event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    const target = event.currentTarget;
    if (event.buttons === 0) show(target);
    else addEventListener('pointerup', () => setTimeout(() => show(target)), {once: true});
  };
  const show = (target: HTMLElement) => {
    const area = target.getBoundingClientRect();
    const list = menu.current;
    if (list === null || list.matches(':popover-open')) return;
    list.showPopover();
    const {width, height} = list.getBoundingClientRect();
    const below = area.bottom + 4;
    const top = below + height > innerHeight ? Math.max(area.top - height - 4, 8) : below;
    list.style.top = `${top}px`;
    list.style.left = `${Math.max(Math.min(area.left, innerWidth - width - 8), 8)}px`;
    list.querySelector<HTMLElement>('button:enabled')?.focus();
  };
  return createElement(
    'div',
    {style: FILL},
    createElement('button', {
      type: 'button',
      'aria-haspopup': 'menu',
      'aria-label': label ?? undefined,
      onClick: longPress ? undefined : open,
      // The right mouse button, and a long touch everywhere but in Safari on iOS.
      onContextMenu: longPress ? openOnRelease : undefined,
      onTouchStart: () => (touched.current = performance.now()),
      // The browser took the touch to scroll, and still tells when the finger leaves.
      onPointerCancel: () => (touched.current = Infinity),
      // The menu would close again if it opened before the finger leaves.
      onTouchEnd: (event: TouchEvent<HTMLElement>) =>
        longPress && performance.now() - touched.current >= LONG_TOUCH && open(event),
      style: {
        ...FILL,
        padding: 0,
        border: 0,
        background: 'none',
        cursor: 'pointer',
        userSelect: 'none',
        WebkitTouchCallout: 'none',
      },
    }),
    createElement(
      'div',
      {
        ref: menu,
        popover: 'auto',
        role: 'menu',
        style: {
          position: 'fixed',
          margin: 0,
          padding: 4,
          minWidth: 180,
          maxHeight: '80vh',
          overflow: 'auto',
          borderRadius: 12,
          border: `1px solid ${LINE}`,
          boxShadow: '0 8px 30px rgb(0 0 0 / 0.25)',
          font: FONT,
        },
      },
      title && createElement('div', {style: {padding: '6px 12px', opacity: 0.6}}, title),
      ...items.map((item) => menuItem(item, () => {
        menu.current?.hidePopover();
        onChosen?.({id: item.id});
      })),
    ),
  );
};

function menuItem({id, title, checked, destructiveIOS, enabled}: MenuItem, choose: () => void) {
  const checks = checked !== null && checked !== undefined;
  return createElement(
    'button',
    {
      key: id,
      type: 'button',
      role: checks ? 'menuitemcheckbox' : 'menuitem',
      'aria-checked': checks ? checked : undefined,
      disabled: enabled === false,
      onClick: choose,
      onKeyDown: (event: {key: string; currentTarget: HTMLElement; preventDefault(): void}) => {
        const {key, currentTarget} = event;
        if (key !== 'ArrowDown' && key !== 'ArrowUp') return;
        event.preventDefault();
        const all = [...currentTarget.parentElement!.querySelectorAll<HTMLElement>('button:enabled')];
        const next = all.indexOf(currentTarget) + (key === 'ArrowDown' ? 1 : -1);
        all.at(next % all.length)?.focus();
      },
      style: {
        display: 'block',
        width: '100%',
        padding: '8px 12px',
        border: 0,
        borderRadius: 8,
        background: 'none',
        font: 'inherit',
        textAlign: 'start',
        color: destructiveIOS ? 'light-dark(#d70015, #ff6961)' : 'inherit',
        opacity: enabled === false ? 0.4 : 1,
      },
    },
    `${checked ? '✓ ' : ''}${title}`,
  );
}
