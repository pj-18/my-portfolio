import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changeMessage, diaryChange, mergeDiary, parseDiary } from '../src/lib/diary-merge.ts';
import type { Diary, DiaryEntry, FilmList } from '../src/lib/letterboxd-types.ts';

/** Entry n was watched and published on day n of 2026. */
const day = (n: number) => new Date(Date.UTC(2026, 0, n)).toISOString();
const entry = (n: number, extra: Partial<DiaryEntry> = {}): DiaryEntry => ({
  id: `letterboxd-watch-${n}`,
  kind: 'watch',
  title: `Film ${n}`,
  year: 2026,
  rating: 3,
  liked: false,
  rewatch: false,
  watched: day(n).slice(0, 10),
  published: day(n),
  url: '',
  poster: null,
  review: [],
  spoilers: false,
  tmdb: null,
  ...extra,
});
const list = (n: number): FilmList => ({
  id: `letterboxd-list-${n}`,
  title: `List ${n}`,
  url: '',
  description: null,
  ranked: false,
  films: [],
  total: 0,
  published: day(n),
});
const diary = (entries: DiaryEntry[], lists: FilmList[] = [], username = 'pj'): Diary => ({
  username,
  name: username,
  profile: '',
  fetchedAt: null,
  entries,
  lists,
});
/** from, from - 1, … to */
const range = (from: number, to: number) => Array.from({ length: from - to + 1 }, (_, i) => from - i);
const ids = (items: { id: string }[]) => items.map((item) => Number(item.id.match(/\d+$/)![0]));

test('a 10-item feed adds to a 50-item history instead of replacing it', () => {
  const saved = diary(range(50, 1).map((n) => entry(n)), range(28, 1).map(list));
  const fresh = diary(range(52, 43).map((n) => entry(n)), range(29, 20).map(list));
  const merged = mergeDiary(saved, fresh);
  assert.deepEqual(ids(merged.entries), range(52, 1));
  assert.deepEqual(ids(merged.lists), range(29, 1));
});

test('a list missing from the feed is kept, whatever its date', () => {
  const merged = mergeDiary(diary([], [list(9), list(5), list(1)]), diary([], [list(9), list(1)]));
  assert.deepEqual(ids(merged.lists), [9, 1, 5]);
});

test('merging the same feed twice changes nothing', () => {
  const fresh = diary([entry(3), entry(2)], [list(1)]);
  const once = mergeDiary(diary([entry(2), entry(1)]), fresh);
  assert.deepEqual(mergeDiary(once, fresh), once);
});

test('an edited rating comes from the feed', () => {
  const merged = mergeDiary(diary([entry(2), entry(1)]), diary([entry(2, { rating: 4.5 })]));
  assert.deepEqual(merged.entries.map((e) => e.rating), [4.5, 3]);
});

test('a log that gains a review is not counted twice', () => {
  const review = entry(2, { id: 'letterboxd-review-2', kind: 'review', review: ['Good.'] });
  const merged = mergeDiary(diary([entry(2), entry(1)]), diary([review]));
  assert.deepEqual(merged.entries.map((e) => e.id), ['letterboxd-review-2', 'letterboxd-watch-1']);
});

test('a rewatch of the same film is its own entry', () => {
  const merged = mergeDiary(diary([entry(1, { title: 'Dune' })]), diary([entry(2, { title: 'Dune', rewatch: true })]));
  assert.deepEqual(ids(merged.entries), [2, 1]);
});

test('an entry deleted from Letterboxd while still in the feed is dropped', () => {
  const merged = mergeDiary(diary(range(4, 1).map((n) => entry(n))), diary([entry(4), entry(2)]));
  assert.deepEqual(ids(merged.entries), [4, 2, 1]);
});

test('an entry from a past year is never dropped, even if the feed skips it', () => {
  const past = entry(2, { watched: '2025-12-31' });
  const merged = mergeDiary(diary([entry(4), entry(3), past]), diary([entry(4), entry(1)]));
  assert.deepEqual(ids(merged.entries), [4, 1, 2]); // 3 was deleted this year; 2 is last year's
});

test('an imported entry and its copy in the feed count once, and the feed wins', () => {
  const imported = entry(2, { url: 'https://boxd.it/abc', published: '2026-01-02T00:00:00.000Z' });
  const live = entry(2, { url: 'https://letterboxd.com/pj/film/two/', poster: 'two.jpg', published: '2026-01-02T18:30:00.000Z' });
  const merged = mergeDiary(diary([imported, entry(1)]), diary([live]));
  assert.deepEqual(merged.entries.map((e) => e.poster), ['two.jpg', null]);
});

test('a poster we found is kept when the feed has none', () => {
  const merged = mergeDiary(diary([entry(1, { poster: 'one.jpg' })]), diary([entry(1)]));
  assert.equal(merged.entries[0].poster, 'one.jpg');
});

test('diaryChange: a new fetch, new lists or a new poster version is no change', () => {
  const before = diary([entry(1, { poster: 'a.jpg?v=1' })]);
  const after = { ...diary([entry(1, { poster: 'a.jpg?v=2' })], [list(1)]), fetchedAt: day(9) };
  assert.equal(changeMessage(diaryChange(before, after)), null);
});

test('diaryChange: finds added, edited and removed entries', () => {
  const change = diaryChange(diary([entry(3), entry(2), entry(1)]), diary([entry(4), entry(3), entry(2, { rating: 5 })]));
  assert.deepEqual([ids(change.added), ids(change.edited), ids(change.removed), change.lost.length], [[4], [2], [1], 0]);
  assert.equal(changeMessage(change), 'Add 1 film (Film 4), update 1 film (Film 2), remove 1 film (Film 1)');
});

test('diaryChange: reports past-year entries that would be lost', () => {
  const past = entry(1, { watched: '2025-06-01' });
  assert.deepEqual(ids(diaryChange(diary([entry(2), past]), diary([entry(2)])).lost), [1]);
  assert.deepEqual(ids(diaryChange(diary([past]), diary([])).lost), [1]);
});

test('parseDiary: refuses anything that is not a diary', () => {
  for (const text of ['', '{', 'null', '{}', '{"username":"pj"}']) assert.throws(() => parseDiary(text));
  assert.equal(parseDiary(JSON.stringify(diary([entry(1)]))).entries.length, 1);
});

test('a film logged late is kept, and sorted by the day it was watched', () => {
  const late = entry(9, { watched: day(2).slice(0, 10) });
  const merged = mergeDiary(diary(range(3, 1).map((n) => entry(n))), diary([late]));
  assert.deepEqual(ids(merged.entries), [3, 9, 2, 1]);
});

test('a feed with only lists keeps the saved entries', () => {
  assert.deepEqual(ids(mergeDiary(diary([entry(1)]), diary([], [list(1)])).entries), [1]);
});

test('nothing saved, or another account saved: just the feed', () => {
  const fresh = diary([entry(2)]);
  assert.deepEqual(mergeDiary(null, fresh), fresh);
  assert.deepEqual(mergeDiary(diary([entry(1)], [], 'someone'), fresh), fresh);
});
