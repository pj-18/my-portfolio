import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filmSlug, offsetMinutes, showStatus, showTimes, slugify } from '../src/lib/up-next.ts';

const IST = '+05:30';
/** A moment on the cinema's clock. */
const at = (local: string) => Date.parse(`${local}:00${IST}`);
const clock = (ms: number | null) => new Date(ms! + 330 * 60_000).toISOString().slice(0, 16);
const status = (times: ReturnType<typeof showTimes>, local: string) => showStatus(times, at(local), offsetMinutes(IST));

test('offsetMinutes: either side of UTC, and 0 for anything else', () => {
  assert.equal(offsetMinutes('+05:30'), 330);
  assert.equal(offsetMinutes('-03:30'), -210);
  assert.equal(offsetMinutes('+00:00'), 0);
  assert.equal(offsetMinutes('IST'), 0);
});

test('showTimes: wraps after the film and a 15-minute interval, and goes an hour after the film', () => {
  const times = showTimes('2026-12-18', '21:00', 120, IST);
  assert.deepEqual([times.day, times.start, times.wraps, times.gone].map(clock), [
    '2026-12-18T00:00',
    '2026-12-18T21:00',
    '2026-12-18T23:15',
    '2026-12-19T00:00',
  ]);
});

test('showTimes: 150 minutes when the length is not known', () => {
  for (const runtime of [null, undefined, 0]) {
    assert.equal(clock(showTimes('2026-12-18', '10:00', runtime, IST).wraps), '2026-12-18T12:45');
  }
});

test('showTimes: without a time, it stays up until the end of the day', () => {
  const times = showTimes('2026-12-18', undefined, 120, IST);
  assert.deepEqual([times.start, times.wraps, clock(times.gone)], [null, null, '2026-12-19T00:00']);
  assert.equal(status(times, '2026-12-18T23:59').num, 'Today');
  assert.equal(status(times, '2026-12-19T00:00').state, 'gone');
});

test('showStatus: counts days on the cinema’s calendar, not in UTC', () => {
  const times = showTimes('2026-12-18', '21:00', 120, IST);
  const stub = (local: string) => Object.values(status(times, local)).slice(1).join(' ').trim();
  assert.equal(stub('2026-12-08T12:00'), '10 days to go');
  assert.equal(stub('2026-12-16T23:59'), '2 days to go');
  assert.equal(stub('2026-12-17T00:00'), '1 day to go');
  // still the 17th in UTC until 5:30 AM
  assert.equal(stub('2026-12-18T00:00'), 'Today');
  assert.equal(stub('2026-12-18T20:59'), 'Today');
});

test('showStatus: changes on the minute as the evening goes on', () => {
  const times = showTimes('2026-12-18', '21:00', 120, IST);
  assert.deepEqual(status(times, '2026-12-18T21:00'), { state: 'rolling', num: 'Rolling', unit: 'till 23:15' });
  assert.equal(status(times, '2026-12-18T23:14').state, 'rolling');
  assert.equal(status(times, '2026-12-18T23:15').state, 'wrapped');
  assert.equal(status(times, '2026-12-18T23:59').state, 'wrapped');
  assert.equal(status(times, '2026-12-19T00:00').state, 'gone');
});

test('showStatus: a late show is still rolling after midnight', () => {
  const times = showTimes('2026-12-31', '23:30', 150, IST);
  assert.deepEqual(status(times, '2027-01-01T01:00'), { state: 'rolling', num: 'Rolling', unit: 'till 02:15' });
  assert.equal(status(times, '2027-01-01T03:00').state, 'gone');
});

test('slugify: the way Letterboxd names its pages', () => {
  for (const [title, slug] of [
    ['Spider-Man: Across the Spider-Verse', 'spider-man-across-the-spider-verse'],
    ['Dune: Part Three', 'dune-part-three'],
    ['Fast & Furious', 'fast-furious'],
    ['Amélie', 'amelie'],
    ["Harry Potter and the Philosopher's Stone", 'harry-potter-and-the-philosophers-stone'],
    ['Harry Potter and the Philosopher’s Stone', 'harry-potter-and-the-philosophers-stone'],
    ['  ...Nuvve Nuvve!  ', 'nuvve-nuvve'],
  ]) {
    assert.equal(slugify(title), slug);
  }
});

test('filmSlug: from the link if there is one, else from the title', () => {
  assert.equal(filmSlug({ film: 'https://letterboxd.com/film/Dune-Part-Three/?utm=x', title: 'Dune' }), 'dune-part-three');
  assert.equal(filmSlug({ film: '/film/dune-part-three/' }), 'dune-part-three');
  assert.equal(filmSlug({ film: ' ', title: 'Dune: Part Three' }), 'dune-part-three');
  assert.equal(filmSlug({ title: '???' }), null);
  assert.equal(filmSlug({}), null);
});
