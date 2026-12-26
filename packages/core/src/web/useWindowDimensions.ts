// Replaces the `useWindowDimensions` of React Native for Web, see `web/metro.config.js`.

import {useSyncExternalStore} from 'react';
import {Dimensions, type ScaledSize} from 'react-native';

const UNKNOWN: ScaledSize = {width: 0, height: 0, scale: 1, fontScale: 1};

const subscribe = (changed: () => void) => {
  const subscription = Dimensions.addEventListener('change', changed);
  return () => subscription.remove();
};

/**
 * A server does not know the window. The browser first draws the same page, or
 * React keeps what was drawn for no window, and then the one for its size.
 */
export default function useWindowDimensions(): ScaledSize {
  return useSyncExternalStore(
    subscribe,
    () => Dimensions.get('window'),
    () => UNKNOWN,
  );
}
