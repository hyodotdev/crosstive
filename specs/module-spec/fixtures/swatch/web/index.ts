// The web implementation of the generator fixture `Swatches`.

import {createElement, useImperativeHandle, useRef} from 'react';
import type {WebView} from 'crosstive/src/web';

import type {SwatchEvents, SwatchHandle, SwatchProps} from '../src';

const COLORS = {warm: '#f57c00', cool: '#1976d2'};

/** A colored box with a label, drawn with the DOM. */
export const Swatch: WebView<SwatchProps, SwatchEvents, SwatchHandle> = (props) => {
  const {label, cornerRadius, note = null, tone, onPressed, onStarted, onFlashed, ref} = props;
  const box = useRef<HTMLDivElement>(null);
  // What `flash` reports is what the last render showed.
  const shown = useRef({label, cornerRadius, note, tone});
  shown.current = {label, cornerRadius, note, tone};
  const handlers = useRef({onStarted, onFlashed});
  handlers.current = {onStarted, onFlashed};

  useImperativeHandle(
    ref,
    () => ({
      flash(times) {
        const element = box.current;
        if (element === null) {
          return;
        }
        handlers.current.onStarted?.();
        const blink = element.animate([{opacity: 1}, {opacity: 0.3}, {opacity: 1}], {duration: 80, iterations: times});
        blink.onfinish = () => {
          const {width, height} = element.getBoundingClientRect();
          handlers.current.onFlashed?.({props: shown.current, times, width, height});
        };
      },
    }),
    [],
  );

  return createElement(
    'div',
    {
      ref: box,
      onClick: () => onPressed?.({label}),
      style: {
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        color: 'white',
        fontFamily: 'system-ui, sans-serif',
        borderRadius: cornerRadius,
        backgroundColor: COLORS[tone],
      },
    },
    createElement('strong', null, label),
    note === null ? null : createElement('small', null, note),
  );
};
