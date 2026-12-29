import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseFeed } from '../src/lib/letterboxd-feed.ts';

/* Items copied from the real feed and cut short. */

const watch = `<item> <title>Dune: Part Three, 2026 - ★★★★½</title> <link>https://letterboxd.com/pj_18/film/dune-part-three/1/</link> <guid isPermaLink="false">letterboxd-watch-1637909080</guid> <pubDate>Sat, 19 Dec 2026 10:53:12 +1300</pubDate> <letterboxd:watchedDate>2026-12-19</letterboxd:watchedDate> <letterboxd:rewatch>Yes</letterboxd:rewatch> <letterboxd:filmTitle>Dune: Part Three</letterboxd:filmTitle> <letterboxd:filmYear>2026</letterboxd:filmYear> <letterboxd:memberRating>4.5</letterboxd:memberRating> <letterboxd:memberLike>Yes</letterboxd:memberLike> <tmdb:movieId>1170608</tmdb:movieId> <description><![CDATA[ <p><img src="https://a.ltrbxd.com/resized/film-poster/1057461-dune-part-three-0-600-0-900-crop.jpg?v=f5&amp;w=1"/></p> <p>Watched on Saturday December 19, 2026.</p> ]]></description> <dc:creator>Praveen Kumar</dc:creator> </item>`;

const review = (text: string, extra = '') =>
  `<item> <title>Godzilla Minus Zero, 2026</title> <link>https://letterboxd.com/pj_18/film/godzilla-minus-zero/</link> <guid isPermaLink="false">letterboxd-review-1615644510</guid> <pubDate>Sat, 5 Dec 2026 11:58:18 +1300</pubDate> ${extra} <letterboxd:filmTitle>Godzilla Minus Zero</letterboxd:filmTitle> <description><![CDATA[ <p><img src="https://a.ltrbxd.com/a.jpg"/></p> ${text} ]]></description> </item>`;

const list = (body: string, title = 'Marvel Cinematic Universe') =>
  `<item> <title>${title}</title> <link>https://letterboxd.com/pj_18/list/marvel-cinematic-universe/</link> <guid isPermaLink="false">letterboxd-list-90898438</guid> <pubDate>Wed, 23 Dec 2026 08:34:36 +1300</pubDate> <description><![CDATA[ ${body} ]]></description> </item>`;
const li = (title: string, slug: string, note = '') => `<li> <a href="https://letterboxd.com/film/${slug}/">${title}</a> ${note} </li>`;

const feed = (...items: string[]) =>
  parseFeed(`<?xml version='1.0' encoding='utf-8'?>\n<rss version="2.0"><channel> <title>Letterboxd - Praveen Kumar</title> <link>https://letterboxd.com/pj_18/</link> ${items.join('\n')} </channel></rss>`, 'pj_18');

test('a logged film: every field, and no text from "Watched on …"', () => {
  assert.deepEqual(feed(watch).entries, [
    {
      id: 'letterboxd-watch-1637909080',
      kind: 'watch',
      title: 'Dune: Part Three',
      year: 2026,
      rating: 4.5,
      liked: true,
      rewatch: true,
      watched: '2026-12-19',
      published: '2026-12-18T21:53:12.000Z',
      url: 'https://letterboxd.com/pj_18/film/dune-part-three/1/',
      poster: 'https://a.ltrbxd.com/resized/film-poster/1057461-dune-part-three-0-600-0-900-crop.jpg?v=f5&w=1',
      review: [],
      spoilers: false,
      tmdb: 1170608,
    },
  ]);
});

test('a review: plain-text paragraphs, with line breaks kept and tags and entities gone', () => {
  const [entry] = feed(review('<p>The climax felt <i>little</i> dragged<br />3.75/5</p><p>Tom &amp; Jerry &lt;3 &#039;twas &#x1F62D;</p><p> </p>')).entries;
  assert.equal(entry.kind, 'review');
  assert.deepEqual(entry.review, ['The climax felt little dragged\n3.75/5', "Tom & Jerry <3 'twas 😭"]);
});

test('a review with spoilers is marked, and the warning is not part of it', () => {
  const [entry] = feed(review('<p><em>This review may contain spoilers.</em></p> <p>He dies.</p>')).entries;
  assert.equal(entry.spoilers, true);
  assert.deepEqual(entry.review, ['He dies.']);
  assert.equal(feed(review('<p>He dies.</p>')).entries[0].spoilers, false);
});

test('what an entry leaves out is null or false, and the day it was logged stands in for the day it was watched', () => {
  const [entry] = feed(review('<p>Good.</p>')).entries;
  assert.deepEqual(
    [entry.year, entry.rating, entry.liked, entry.rewatch, entry.tmdb, entry.watched],
    [null, null, false, false, null, '2026-12-04'],
  );
  const [no] = feed(review('', '<letterboxd:watchedDate>2026-12-02</letterboxd:watchedDate> <letterboxd:rewatch>No</letterboxd:rewatch> <letterboxd:memberLike>No</letterboxd:memberLike>')).entries;
  assert.deepEqual([no.watched, no.rewatch, no.liked], ['2026-12-02', false, false]);
});

test('a list: its films in order, the ones the feed cuts off counted, and its description', () => {
  const [ranked] = feed(list(`<p>Ranking Nolan&#039;s films is hard</p> <ol> ${li('Interstellar', 'interstellar')} ${li('Fast &amp; Furious', 'fast-furious')} </ol> <p>...plus 47 more. <a href="https://letterboxd.com/x">View the full list on Letterboxd</a>.</p>`, 'F &amp; F Universe')).lists;
  assert.deepEqual(ranked, {
    id: 'letterboxd-list-90898438',
    title: 'F & F Universe',
    url: 'https://letterboxd.com/pj_18/list/marvel-cinematic-universe/',
    description: "Ranking Nolan's films is hard",
    ranked: true,
    films: [
      { title: 'Interstellar', url: 'https://letterboxd.com/film/interstellar/' },
      { title: 'Fast & Furious', url: 'https://letterboxd.com/film/fast-furious/' },
    ],
    total: 49,
    published: '2026-12-22T19:34:36.000Z',
  });
  const [plain] = feed(list(`<ul> ${li('Iron Man', 'iron-man-2008')} </ul>`)).lists;
  assert.deepEqual([plain.ranked, plain.description, plain.total], [false, null, 1]);
});

test('a list: a note under a film is not part of its title, and does not swallow the next film', () => {
  const note = '<p>The one that started it all🙌, see <a href="https://letterboxd.com/x">this</a></p>';
  const [mcu] = feed(list(`<ul> ${li('Iron Man', 'iron-man-2008', note)} ${li('The Incredible Hulk', 'the-incredible-hulk')} ${li('Thor', 'thor', '<p>Meh</p>')} </ul>`)).lists;
  assert.deepEqual(mcu.films.map((film) => film.title), ['Iron Man', 'The Incredible Hulk', 'Thor']);
  assert.equal(mcu.total, 3);
});

test('the feed: whose it is, films and lists apart, newest first', () => {
  const diary = feed(review('<p>Good.</p>'), list(`<ul> ${li('Thor', 'thor')} </ul>`), watch);
  assert.equal(diary.username, 'pj_18');
  assert.equal(diary.name, 'Praveen Kumar');
  assert.equal(diary.profile, 'https://letterboxd.com/pj_18/');
  assert.deepEqual(diary.entries.map((entry) => entry.title), ['Dune: Part Three', 'Godzilla Minus Zero']);
  assert.equal(diary.lists.length, 1);
});

test('a page that is not a feed has nothing in it, so the sync keeps the last good copy', () => {
  for (const text of ['', '<html><title>Just a moment...</title></html>']) {
    const diary = parseFeed(text, 'pj_18');
    assert.deepEqual([diary.entries, diary.lists], [[], []]);
  }
});
