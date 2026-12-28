import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bestMatch, norm, people, songKey, strip, type AppleSong } from '../src/lib/music-match.ts';
import type { MusicTrack } from '../src/lib/music-types.ts';

const song = (name: string, artist = 'Anyma & Rebūke'): MusicTrack => ({ name, artist, plays: 1, url: '', art: null, preview: null, apple: null });
const result = (trackName: string, artistName = 'Anyma & Rebūke'): AppleSong => ({ trackName, artistName });
/** Which of `results` is picked for `wanted`, as "title / artist". */
const pick = (wanted: MusicTrack, ...results: AppleSong[]) => {
  const best = bestMatch(wanted, results);
  return best && `${best.trackName} / ${best.artistName}`;
};

test('strip and norm: what services add to a name, accents, case and punctuation', () => {
  assert.equal(strip('Naatu Naatu (From "RRR") [Telugu]'), 'Naatu Naatu');
  assert.equal(strip('Bohemian Rhapsody - Remastered 2011'), 'Bohemian Rhapsody');
  assert.equal(strip('Jai Ho feat. Sukhwinder Singh'), 'Jai Ho');
  assert.equal(norm('Rebūke'), 'rebuke');
  assert.equal(norm('A.R. Rahman'), 'a r rahman');
  // a hyphen inside a word stays part of the name
  assert.equal(norm('Spider-Man'), 'spider man');
});

test('people: a collab is split into its artists', () => {
  const none = new Set<string>();
  for (const [credit, names] of [
    ['Anyma & Rebūke', ['Anyma', 'Rebūke']],
    ['Chris Avantgarde x Anyma', ['Chris Avantgarde', 'Anyma']],
    ['Anyma feat. Joji, Rebūke', ['Anyma', 'Joji', 'Rebūke']],
    ['Anyma vs. CamelPhat', ['Anyma', 'CamelPhat']],
  ] as const) {
    assert.deepEqual(people(credit, none), names, credit);
  }
});

test('people: names that only look like a collab stay whole', () => {
  const none = new Set<string>();
  for (const name of ['AC/DC', 'Jamie xx', 'Lil Nas X', 'Daft Punk']) assert.deepEqual(people(name, none), [name]);
  assert.deepEqual(people('Lil Nas X & Jack Harlow', none), ['Lil Nas X', 'Jack Harlow']);
  assert.deepEqual(people('Lil Nas X feat. Billy Ray Cyrus', none), ['Lil Nas X', 'Billy Ray Cyrus']);
  assert.deepEqual(people('Simon & Garfunkel', new Set(['simon & garfunkel'])), ['Simon & Garfunkel']);
});

test('bestMatch: the same song, however each service writes it', () => {
  assert.equal(pick(song('Arabic Kuthu', 'Anirudh Ravichander'), result('Arabic Kuthu (From "Beast")', 'Anirudh Ravichander & Jonita Gandhi')), 'Arabic Kuthu (From "Beast") / Anirudh Ravichander & Jonita Gandhi');
  assert.equal(pick(song('Jai Ho', 'A.R. Rahman'), result('Jai Ho', 'AR Rahman')), 'Jai Ho / AR Rahman');
  assert.equal(pick(song('Syren', 'Anyma & Rebuke'), result('SYREN', 'Rebūke & Anyma')), 'SYREN / Rebūke & Anyma');
});

test('bestMatch: nothing, rather than another song or someone else’s', () => {
  assert.equal(pick(song('Time', 'Hans Zimmer')), null);
  assert.equal(pick(song('Time', 'Hans Zimmer'), result('Timeless', 'Hans Zimmer'), result('Time', 'Pink Floyd')), null);
  assert.equal(pick(song('Timeless', 'Hans Zimmer'), result('Time', 'Hans Zimmer')), null);
});

test('bestMatch: the exact title over a longer one, and the artist alone over a duet, wherever they come in the results', () => {
  assert.equal(pick(song('Time', 'Hans Zimmer'), result('Time Is Running', 'Hans Zimmer'), result('Time', 'Hans Zimmer')), 'Time / Hans Zimmer');
  assert.equal(pick(song('Time', 'Hans Zimmer'), result('Time', 'Hans Zimmer & Tina Guo'), result('Time', 'Hans Zimmer')), 'Time / Hans Zimmer');
  assert.equal(pick(song('Syren (Extended Mix)'), result('Syren'), result('Syren (Extended Mix)')), 'Syren (Extended Mix) / Anyma & Rebūke');
  // when only one of the two is credited, the one named first
  assert.equal(pick(song('Syren'), result('Syren', 'Rebūke'), result('Syren', 'Anyma')), 'Syren / Anyma');
  // all else equal, Apple's first
  assert.equal(bestMatch(song('Time'), [{ ...result('Time'), previewUrl: '1' }, { ...result('Time'), previewUrl: '2' }])?.previewUrl, '1');
});

test('bestMatch: the original unless a remix was played, and the remix if it was', () => {
  const original = result('Syren');
  const remix = result('Syren (Remix)');
  for (const results of [[original, remix], [remix, original]]) {
    assert.equal(bestMatch(song('Syren'), results), original);
    assert.equal(bestMatch(song('Syren (Remix)'), results), remix);
    assert.equal(bestMatch(song('Syren - Remix'), results), remix);
  }
  assert.equal(bestMatch(song('Syren (From "Genesys")'), [remix, original]), original);
  assert.equal(bestMatch(song('Syren - Remix'), [original]), original, 'better than nothing');
});

test('songKey: one lookup for a song however it is written, but its remix is another', () => {
  assert.equal(songKey(song('Naatu Naatu (From "RRR")', 'M.M. Keeravaani')), songKey(song('Naatu naatu', 'M. M. Keeravaani')));
  assert.notEqual(songKey(song('Syren')), songKey(song('Syren (Remix)')));
  assert.notEqual(songKey(song('Syren')), songKey(song('Syren', 'Joji')));
});
