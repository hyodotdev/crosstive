// The Controls module on the web: the browser's own fields, and a menu in a popover.

import {createElement, useId, useRef, type CSSProperties, type MouseEvent} from 'react';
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

type Field<T> = {currentTarget: T};

export const Slider: WebView<SliderProps, SliderEvents, SliderHandle> = (props) => {
  const {value, minimum, maximum, step, color, enabled, label, onChanged, onFinished} = props;
  const finish = ({currentTarget}: Field<HTMLInputElement>) =>
    onFinished?.({value: currentTarget.valueAsNumber});
  return createElement('input', {
    type: 'range',
    value,
    min: minimum ?? 0,
    max: maximum ?? 1,
    step: step ?? 'any',
    disabled: enabled === false,
    'aria-label': label ?? undefined,
    onChange: ({currentTarget}: Field<HTMLInputElement>) =>
      onChanged?.({value: currentTarget.valueAsNumber}),
    onPointerUp: finish,
    onKeyUp: finish,
    style: {...FILL, accentColor: color ?? undefined},
  });
};

export const SegmentedControl: WebView<
  SegmentedControlProps,
  SegmentedControlEvents,
  SegmentedControlHandle
> = ({options, selected, color, enabled, onChanged}) => {
  const name = useId();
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
  const open = (event: MouseEvent<HTMLElement>) => {
    event.preventDefault();
    const area = event.currentTarget.getBoundingClientRect();
    const list = menu.current;
    if (list === null) return;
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
      // A long touch and the right mouse button.
      onContextMenu: longPress ? open : undefined,
      style: {...FILL, padding: 0, border: 0, background: 'none', cursor: 'pointer'},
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

function menuItem({id, title, checked, destructive, enabled}: MenuItem, choose: () => void) {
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
        color: destructive ? 'light-dark(#d70015, #ff6961)' : 'inherit',
        opacity: enabled === false ? 0.4 : 1,
      },
    },
    `${checked ? '✓ ' : ''}${title}`,
  );
}
