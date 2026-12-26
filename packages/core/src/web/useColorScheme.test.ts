import {expect, mock, test} from 'bun:test';

type Read = () => string;

mock.module('react', () => ({
  useSyncExternalStore: (_: unknown, inBrowser: Read, onServer: Read) =>
    `${onServer()}, then ${inBrowser()}`,
}));
mock.module('react-native', () => ({
  View: null,
  StyleSheet: null,
  Appearance: {getColorScheme: () => 'dark'},
}));

test('a page starts light, as the server drew it, and then follows the user', async () => {
  const {default: useColorScheme} = await import('./useColorScheme');
  expect(String(useColorScheme())).toBe('light, then dark');
});
