import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { decodeHeight, encodeHeight, onLand, type LandInfo } from '../src/lib/land.ts';
import { isTold, tourPoints, tourStart, tourWhen, type Brief, type Tour } from '../src/lib/tours.ts';

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const DIR = '../src/data/tours/';
const tours: Tour[] = readdirSync(new URL(DIR, import.meta.url)).map((name) => read(DIR + name));
const land: LandInfo = read('../src/assets/tours/land.json');

const brief = (when: string): Brief => ({ slug: 'x', title: 'X', kicker: '', accent: 'mint', when, from: { name: 'A', at: [78, 17] }, to: [{ name: 'B', at: [80, 13] }] });

test('a trip says when it was with as much as its file knows', () => {
  assert.equal(tourWhen(brief('2026')), '2026');
  assert.equal(tourWhen(brief('2026-03')), 'Mar 2026');
  assert.equal(tourWhen(tours.find((t) => t.slug === 'gokarna-dandeli')!), '10–14 Dec 2026');
});

test('a bare year sorts before any date in it, and after the year before', () => {
  const order = ['2026-12-10', '2026', '2025-12-31', '2026-03'].map((when) => tourStart(brief(when))).sort();
  assert.deepEqual(order, ['2025-12-31', '2026', '2026-03', '2026-12-10']);
});

test('only a trip with days gets a page', () => {
  assert.equal(isTold(brief('2026')), false);
  assert.equal(isTold(tours.find((t) => t.slug === 'gokarna-dandeli')!), true);
});

test('trips have addresses of their own', () => {
  const slugs = tours.map((t) => t.slug);
  assert.equal(new Set([...slugs, 'top', 'so-far', 'main']).size, slugs.length + 3);
});

test('every trip is on the land drawn for them', () => {
  for (const tour of tours) {
    for (const point of tourPoints(tour)) {
      const [x, y] = onLand(land, point);
      assert.ok(Math.min(x, y, 1 - x, 1 - y) > 0.08, `${tour.slug} goes off the land at ${point}: run npm run tours:land`);
    }
  }
});

test('the corners of the land are the corners of its picture', () => {
  const [[w, s], [e, n]] = land.box;
  assert.deepEqual(onLand(land, [w, n]).map((v) => +v.toFixed(6)), [0, 0]);
  assert.deepEqual(onLand(land, [e, s]).map((v) => +v.toFixed(6)), [1, 1]);
});

test('heights survive being stored in a byte', () => {
  for (const metres of [1, 50, 600, 1200, 2400]) assert.ok(Math.abs(decodeHeight(encodeHeight(metres, 2500), 2500) - metres) < 12, `${metres} m`);
  assert.equal(encodeHeight(0, 2500), 0);
  assert.equal(encodeHeight(-3000, 2500), 0);
  assert.equal(encodeHeight(9000, 2500), 255);
});
