import {expect, mock, test} from 'bun:test';

type Read = () => unknown;

mock.module('react', () => ({
  useSyncExternalStore: (_: unknown, inBrowser: Read, onServer: Read) =>
    [onServer(), inBrowser()],
}));
mock.module('react-native', () => ({
  View: null,
  StyleSheet: null,
  Appearance: {getColorScheme: () => 'dark'},
  Dimensions: {get: () => ({width: 1280})},
}));

test('a page starts light, as the server drew it, and then follows the user', async () => {
  const {default: useColorScheme} = await import('./useColorScheme');
  expect<unknown>(useColorScheme()).toEqual(['light', 'dark']);
});

test('a page starts without a size, as the server drew it, and then takes the one of the window', async () => {
  const {default: useWindowDimensions} = await import('./useWindowDimensions');
  expect<unknown>(useWindowDimensions()).toEqual([
    {width: 0, height: 0, scale: 1, fontScale: 1},
    {width: 1280},
  ]);
});
