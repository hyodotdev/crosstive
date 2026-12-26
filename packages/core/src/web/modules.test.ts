import {expect, mock, test} from 'bun:test';

import {CrosstiveError, registerErrors} from '../errors';
import * as c from './codecs';

// Bun cannot read React Native's Flow types, and nothing here draws.
mock.module('react-native', () => ({View: null, StyleSheet: null, Appearance: null, Dimensions: null}));
const {allArgs, load, loadedModule} = await import('./modules');

const Options = c.record([
  ['title', () => c.option(c.string)],
  ['size', () => c.option(c.f64)],
]);

test('only an options record at the end may be left out', () => {
  expect(allArgs('Demo', 'open', [['options', Options]], [])).toEqual([{}]);
  expect(() => allArgs('Demo', 'send', [['letter', Options]], [])).toThrow('takes 1 arguments, got 0');
});

test('an optional argument at the end is null when it is left out', () => {
  const params = [
    ['text', c.string],
    ['voice', c.option(c.string)],
  ] as const;
  expect(allArgs('Demo', 'read', params, ['Hello'])).toEqual(['Hello', null]);
  expect(allArgs('Demo', 'read', params, ['Hello', 'Ada'])).toEqual(['Hello', 'Ada']);
  expect(() => allArgs('Demo', 'name', [params[1], params[0]], [])).toThrow('takes 2 arguments, got 0');
});

test('an error says what its code means unless it brings a message', () => {
  class DemoError extends CrosstiveError {}
  registerErrors('Demo', {DemoError}, {DemoError: {busy: 'The page is open.'}});
  const error = (fields: {code: string; message?: string}) =>
    globalThis.__crosstiveError('DemoError', {module: 'Demo', ...fields});
  expect(error({code: 'busy'})).toBeInstanceOf(DemoError);
  expect(error({code: 'busy'}).message).toBe('The page is open.');
  expect(error({code: 'busy', message: 'Two are open.'}).message).toBe('Two are open.');
  expect(error({code: 'other'}).message).toContain('other');
});

test('a call begins at once, so a stop right after it comes later', async () => {
  const calls: string[] = [];
  const implementation = {
    listen: async () => void calls.push('listen'),
    stop: () => void calls.push('stop'),
    refuse: () => {
      throw new Error('no');
    },
  };
  await load(
    {
      kind: 'platform',
      name: 'Order',
      implementation,
      members: [
        {kind: 'async', name: 'listen', params: [], returns: c.unit},
        {kind: 'sync', name: 'stop', params: [], returns: c.unit},
        {kind: 'async', name: 'refuse', params: [], returns: c.unit},
      ],
    } as unknown as Parameters<typeof load>[0],
    null as never,
    String,
  );
  const module = loadedModule('Order') as Record<string, () => unknown>;
  const listening = module.listen();
  module.stop();
  await listening;
  expect(calls).toEqual(['listen', 'stop']);
  // What it throws at once is still an answer of the promise.
  expect(module.refuse()).rejects.toThrow('no');
});
