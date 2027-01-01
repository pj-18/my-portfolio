import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pickPhotos, type Folder } from '../src/lib/photo-pick.ts';

const mine = (files: string[], notes: Folder['notes'] = { 'sea.jpg': {}, 'hills.jpg': {} }): Folder => ({ name: 'mine', files, notes });
const placeholders: Folder = {
  name: 'placeholders',
  files: ['painted-2.jpg', 'painted-1.jpg'],
  notes: { 'painted-1.jpg': {}, 'painted-2.jpg': {} },
};
const pick = (own: Folder) => {
  const { folder, files } = pickPhotos(own, placeholders);
  return [folder.name, ...files];
};

test('own photos show without the placeholders, in the order of photos.json', () => {
  assert.deepEqual(pick(mine(['hills.jpg', 'sea.jpg'])), ['mine', 'sea.jpg', 'hills.jpg']);
});

test('the placeholders show when the folder of own photos is empty', () => {
  assert.deepEqual(pick(mine([])), ['placeholders', 'painted-1.jpg', 'painted-2.jpg']);
});

test('the placeholders show when every own photo is hidden', () => {
  const hidden = { 'sea.jpg': { hidden: true }, 'hills.jpg': { hidden: true } };
  assert.deepEqual(pick(mine(['sea.jpg', 'hills.jpg'], hidden)), ['placeholders', 'painted-1.jpg', 'painted-2.jpg']);
});

test('a photo that photos.json does not list goes last', () => {
  assert.deepEqual(pick(mine(['b.jpg', 'a.jpg', 'sea.jpg'])), ['mine', 'sea.jpg', 'a.jpg', 'b.jpg']);
});
