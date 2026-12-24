import assert from 'node:assert/strict';
import { test } from 'node:test';
import { entryNumber, exportEntries, parseCsv, reviewParagraphs } from '../src/lib/diary-export.ts';

test('parseCsv: commas, quotes and line breaks inside quotes; Windows line endings; a BOM', () => {
  const rows = parseCsv('\uFEFFName,Review\r\n"Crouching Tiger, Hidden Dragon","Said ""wow"".\r\n\r\nTwice."\r\nDune,\r\n', 'x.csv', ['Name']);
  assert.deepEqual(rows, [
    { Name: 'Crouching Tiger, Hidden Dragon', Review: 'Said "wow".\n\nTwice.' },
    { Name: 'Dune', Review: '' },
  ]);
});

test('parseCsv: stops on a missing column, an uneven row or a cut-off file', () => {
  assert.throws(() => parseCsv('Name\nDune\n', 'x.csv', ['Name', 'Year']), /x\.csv has no "Year" column/);
  assert.throws(() => parseCsv('Name,Year\nDune\n', 'x.csv', ['Name']), /row 1/);
  assert.throws(() => parseCsv('Name\n"Dune', 'x.csv', ['Name']), /quoted/);
});

test('entryNumber: a short link holds the number in the feed', () => {
  assert.equal(entryNumber('https://boxd.it/hVbYvp'), '1641936349');
  assert.equal(entryNumber('https://boxd.it/hUEFKf'), '1641142655');
  assert.equal(entryNumber('https://boxd.it/hrwFS7'), '1598100667');
  // a film's own link, not a diary entry's
  for (const link of ['', 'https://boxd.it/VD0i', 'https://letterboxd.com/film/dune/']) assert.throws(() => entryNumber(link));
});

test('reviewParagraphs: blank lines split it, tags go, entities are decoded', () => {
  assert.deepEqual(reviewParagraphs('<i>Good</i> &amp; loud\nvery\n\n\nThe end <3'), ['Good & loud\nvery', 'The end <3']);
  assert.deepEqual(reviewParagraphs('<scr<b>ipt>Nice try'), ['Nice try']);
});

test('exportEntries: puts the three files together', () => {
  const [first, second] = exportEntries({
    diary:
      'Date,Name,Year,Letterboxd URI,Rating,Rewatch,Tags,Watched Date\n' +
      '2026-12-20,Avengers: Doomsday,2026,https://boxd.it/hUEFKf,1.5,,"cinema, amb",2026-12-19\n' +
      '2026-12-21,DNK,2026,https://boxd.it/hVbYvp,,Yes,,2026-12-20\n',
    reviews: 'Name,Year,Letterboxd URI,Review\nAvengers: Doomsday,2026,https://boxd.it/hUEFKf,No.\n',
    likes: 'Date,Name,Year,Letterboxd URI\n2026-12-21,DNK,2026,https://boxd.it/abcd\n',
  });
  assert.deepEqual(
    [first.id, first.kind, first.rating, first.liked, first.rewatch, first.watched, first.published, first.review],
    ['letterboxd-review-1641142655', 'review', 1.5, false, false, '2026-12-19', '2026-12-20T00:00:00.000Z', ['No.']],
  );
  assert.deepEqual(
    [second.id, second.rating, second.liked, second.rewatch, second.review],
    ['letterboxd-watch-1641936349', null, true, true, []],
  );
});
