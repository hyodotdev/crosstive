// Replaces the `useColorScheme` of React Native for Web, see `web/metro.config.js`.

import {useSyncExternalStore} from 'react';
import {Appearance, type ColorSchemeName} from 'react-native';

const subscribe = (changed: () => void) => {
  const subscription = Appearance.addChangeListener(changed);
  return () => subscription.remove();
};

/**
 * A page drawn on a server is light. The browser first draws the same, or React
 * keeps the light colors, and then changes to the user's scheme.
 */
export default function useColorScheme(): ColorSchemeName | null | undefined {
  return useSyncExternalStore(subscribe, Appearance.getColorScheme, () => 'light');
}
