import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pickPhotos } from '../src/lib/photo-pick.ts';

const notes = {
  'sea.jpg': { title: 'Sea' },
  'hills.jpg': { title: 'Hills' },
  'painted-1.jpg': { placeholder: true },
  'painted-2.jpg': { placeholder: true },
};
const painted = ['painted-2.jpg', 'painted-1.jpg'];

test('real photos push the placeholders out, and keep the order of photos.json', () => {
  assert.deepEqual(pickPhotos([...painted, 'hills.jpg', 'sea.jpg'], notes), ['sea.jpg', 'hills.jpg']);
});

test('the placeholders come back once the last real photo is gone', () => {
  assert.deepEqual(pickPhotos(painted, notes), ['painted-1.jpg', 'painted-2.jpg']);
});

test('the placeholders come back when every real photo is hidden', () => {
  const hidden = { ...notes, 'sea.jpg': { hidden: true }, 'hills.jpg': { hidden: true } };
  assert.deepEqual(pickPhotos(['sea.jpg', 'hills.jpg', ...painted], hidden), ['painted-1.jpg', 'painted-2.jpg']);
});

test('a photo that photos.json does not list is real, and goes last', () => {
  assert.deepEqual(pickPhotos(['b.jpg', 'a.jpg', 'sea.jpg', ...painted], notes), ['sea.jpg', 'a.jpg', 'b.jpg']);
});
