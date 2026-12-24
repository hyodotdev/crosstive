import {expect, test} from 'bun:test';

import {DATA_DIR, Files} from './files';
import {wasi} from './wasi';

const DATA = 3;

function disk() {
  const files = new Files('test');
  const memory = new WebAssembly.Memory({initial: 1});
  const imports = wasi(files, () => memory);
  const put = (text: string, at: number) =>
    new TextEncoder().encodeInto(text, new Uint8Array(memory.buffer, at)).written;
  const rename = (from: string, to: string) =>
    (imports.path_rename as (...args: number[]) => number)(DATA, 0, put(from, 0), DATA, 512, put(to, 512));
  return {files, rename};
}

test('a rename moves a file, or a folder with what is in it', () => {
  const {files, rename} = disk();
  const note = files.create(`${DATA_DIR}/note`);
  files.mkdirs(`${DATA_DIR}/box`);
  expect(rename('note', 'box/note')).toBe(0);
  expect(rename('box', 'chest')).toBe(0);
  expect([...files.nodes]).toEqual([[`${DATA_DIR}/chest/note`, note]]);
});

test('a rename that cannot be leaves everything where it is', () => {
  const {files, rename} = disk();
  files.create(`${DATA_DIR}/note`);
  files.mkdirs(`${DATA_DIR}/box`);
  expect(rename('note', 'note')).toBe(0);
  expect(rename('nothing', 'other')).toBe(44); // ENOENT
  expect(rename('note', 'nowhere/note')).toBe(44);
  expect(rename('box', 'box/inside')).toBe(28); // EINVAL
  expect(rename('note', 'box')).toBe(31); // EISDIR
  expect([...files.nodes.keys()]).toEqual([`${DATA_DIR}/note`]);
  expect(files.dirs.has(`${DATA_DIR}/box`)).toBe(true);
});
