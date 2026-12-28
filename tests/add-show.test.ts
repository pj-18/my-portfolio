import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { lookUp, parseShows, readDate, readShow, readTime, sortShows, type ShowInput } from '../scripts/up-next-shared.ts';
import { showTimes } from '../src/lib/up-next.ts';

const TODAY = '2026-12-10';
const form = (answers: Partial<ShowInput>): ShowInput => ({
  film: 'Dune: Part Three',
  date: '18 Dec',
  time: '',
  cinema: '',
  otherCinema: '',
  tag: '',
  ...answers,
});
/** Answers every request the same way, without the network. Returns the addresses asked for. */
function answer(t: TestContext, reply: () => Response): string[] {
  const asked: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string | URL | Request) => {
    asked.push(String(url));
    return reply();
  });
  return asked;
}

test('readDate: the ways a date gets typed on a phone', () => {
  for (const text of [
    '2026-12-18', '18/12/2026', '18-12-26', '18.12', '18/12', '18 Dec', '18th december', 'Dec 18', 'December 18, 2026',
    'Fri 18 December 2026', 'Friday, Dec 18th', '  18   DEC ',
  ]) {
    assert.equal(readDate(text, TODAY), '2026-12-18', text);
  }
});

test('readDate: day first, never month first', () => {
  assert.equal(readDate('1/2/2027', TODAY), '2027-02-01');
  assert.equal(readDate('12/18/2026', TODAY), null);
});

test('readDate: without a year, the next one to come', () => {
  assert.equal(readDate('10 Dec', TODAY), '2026-12-10');
  assert.equal(readDate('9 Dec', TODAY), '2027-12-09');
  assert.equal(readDate('1 Jan', TODAY), '2027-01-01');
  // a year that's typed is taken as it is, even in the past
  assert.equal(readDate('9 Dec 2026', TODAY), '2026-12-09');
});

test('readDate: 29 February, in leap years only', () => {
  assert.equal(readDate('29 Feb', '2028-01-15'), '2028-02-29');
  assert.equal(readDate('29 Feb', '2027-12-20'), '2028-02-29');
  assert.equal(readDate('29 Feb', TODAY), null);
  assert.equal(readDate('29/2/2027', TODAY), null);
});

test('readDate: anything else is not a date', () => {
  for (const text of ['', 'tomorrow', 'Friday', '31 Nov', '0 Dec', '18 De', '18 Foo', '2026-13-01', '18', '2026/12/18']) {
    assert.equal(readDate(text, TODAY), null, text);
  }
});

test('readTime: 24-hour times only', () => {
  for (const [text, time] of [['20:50', '20:50'], ['9:05', '09:05'], ['20.50', '20:50'], [' 0 : 00 ', '00:00'], ['23:59', '23:59']]) {
    assert.equal(readTime(text), time, text);
  }
  for (const text of ['24:00', '20:60', '8:50 pm', '2050', '8', '20:5']) assert.equal(readTime(text), null, text);
});

test('readShow: a title, with everything filled in', async () => {
  const { booking, problems, slug } = await readShow(
    form({ film: ' Dune:  Part Three ', time: '9:05', cinema: 'AMB Cinemas: Gachibowli', tag: ' IMAX ' }),
    TODAY,
  );
  assert.deepEqual(booking, { title: 'Dune: Part Three', date: '2026-12-18', time: '09:05', at: 'AMB Cinemas: Gachibowli', tag: 'IMAX' });
  assert.deepEqual(problems, []);
  assert.equal(slug, 'dune-part-three');
});

test('readShow: the cinema typed in wins, and "Another cinema" alone is no cinema', async () => {
  const cinema = async (answers: Partial<ShowInput>) => (await readShow(form(answers), TODAY)).booking?.at;
  assert.equal(await cinema({ cinema: 'AMB Cinemas: Gachibowli', otherCinema: 'Sudarshan 35MM' }), 'Sudarshan 35MM');
  assert.equal(await cinema({ cinema: 'Another cinema (type it below)' }), undefined);
});

test('readShow: any Letterboxd link becomes the film’s own page', async (t) => {
  const asked = answer(t, () => new Response(null, { status: 302, headers: { location: 'https://letterboxd.com/film/dune-part-three/' } }));
  for (const film of [
    'https://letterboxd.com/film/dune-part-three/',
    'letterboxd.com/pj_18/film/dune-part-three/1/',
    'Dune: Part Three https://www.letterboxd.com/film/dune-part-three?utm=x',
  ]) {
    assert.deepEqual((await readShow(form({ film }), TODAY)).booking, { film: 'https://letterboxd.com/film/dune-part-three/', date: '2026-12-18' }, film);
  }
  assert.deepEqual(asked, [], 'only a short link has to be looked up');
  assert.equal((await readShow(form({ film: 'https://boxd.it/abcd' }), TODAY)).slug, 'dune-part-three');
  assert.deepEqual(asked, ['https://boxd.it/abcd']);
});

test('readShow: a link that isn’t a film’s, or can’t be opened, is a problem', async (t) => {
  let reply = () => new Response(null, { status: 302, headers: { location: 'https://letterboxd.com/pj_18/list/marvel/' } });
  answer(t, () => reply());
  const problem = async (film: string) => (await readShow(form({ film }), TODAY)).problems.join();
  assert.match(await problem('https://boxd.it/list'), /isn't a Letterboxd film page/);
  assert.match(await problem('https://letterboxd.com/pj_18/'), /isn't a Letterboxd film page/);
  reply = () => { throw new Error('offline'); };
  assert.match(await problem('https://boxd.it/abcd'), /Couldn't open/);
});

test('readShow: reports every problem at once, and books nothing', async () => {
  const { booking, problems } = await readShow(form({ film: ' ', date: 'soon', time: '8pm' }), TODAY);
  assert.equal(booking, null);
  assert.equal(problems.length, 3);
  for (const [i, start] of [/^Film is empty/, /^Date "soon"/, /^Time "8pm"/].entries()) assert.match(problems[i], start);
});

test('readShow: a date that has passed is a problem; today is not', async () => {
  const past = await readShow(form({ date: '9 Dec 2026' }), TODAY);
  assert.equal(past.booking, null);
  assert.deepEqual(past.problems, ['Date 2026-12-09 has already passed.']);
  assert.equal((await readShow(form({ date: '10 Dec 2026' }), TODAY)).booking?.date, TODAY);
});

test('readShow: "today" is the cinema’s, which starts 5½ hours before UTC’s', async (t) => {
  // half past midnight on New Year's Day in India; still 31 December in UTC
  t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-12-31T19:00:00Z') });
  assert.deepEqual((await readShow(form({ date: '31 Dec 2026' }))).problems, ['Date 2026-12-31 has already passed.']);
  assert.equal((await readShow(form({ date: '31 Dec' }))).booking?.date, '2027-12-31');
  assert.equal((await readShow(form({ date: '1 Jan' }))).booking?.date, '2027-01-01');
});

test('the latest of late shows is over before its date passes in UTC, when it leaves the saved list', () => {
  const { gone } = showTimes('2026-12-18', '23:59', 210, '+05:30');
  assert.equal(new Date(gone).toISOString().slice(0, 10), '2026-12-18');
});

test('parseShows: keeps the shows, drops the rest, and throws if it is not a list', () => {
  const show = { title: 'Dune', date: '2026-12-18' };
  assert.deepEqual(parseShows(JSON.stringify([show, null, { title: 'No date' }, { date: '2026-12-18' }])), [show]);
  for (const text of [undefined, '', ' \n']) assert.deepEqual(parseShows(text), []);
  assert.throws(() => parseShows('{}'), /isn't a list/);
  assert.throws(() => parseShows('[{'));
});

test('sortShows: soonest first, a show without a time before the day’s others', () => {
  const shows = [
    { title: 'D', date: '2026-12-19' },
    { title: 'C', date: '2026-12-18', time: '21:00' },
    { title: 'B', date: '2026-12-18', time: '09:30' },
    { title: 'A', date: '2026-12-18' },
  ];
  assert.equal(sortShows(shows).map((s) => s.title).join(''), 'ABCD');
  assert.equal(shows[0].title, 'D', 'the list passed in is left alone');
});

const filmPage = (info: object) => `<html><script type="application/ld+json">
/* <![CDATA[ */
${JSON.stringify(info)}
/* ]]> */
</script><a href="/films/year/2009/">2009</a> <p class="text-link text-footer"> 107&nbsp;mins &nbsp; More at</p></html>`;

test('lookUp: reads a film’s page', async (t) => {
  const image = 'https://a.ltrbxd.com/resized/film-poster/4/3/5/8/2/43582-fast-furious-0-600-0-900-crop.jpg?v=e1';
  let page = filmPage({ image, name: 'Fast & Furious', url: 'https://letterboxd.com/film/fast-furious/', releasedEvent: [{ startDate: '2009' }] });
  const asked = answer(t, () => new Response(page));
  assert.deepEqual(await lookUp('fast-furious'), {
    slug: 'fast-furious',
    title: 'Fast & Furious',
    year: 2009,
    runtime: 107,
    poster: 'https://a.ltrbxd.com/resized/film-poster/4/3/5/8/2/43582-fast-furious-0-230-0-345-crop.jpg?v=e1',
    url: 'https://letterboxd.com/film/fast-furious/',
  });
  assert.deepEqual(asked, ['https://letterboxd.com/film/fast-furious/']);
  // an unreleased film may have nothing but its name
  page = filmPage({ name: 'Untitled' }).replace(/<a.*<\/p>/, '');
  assert.deepEqual(await lookUp('untitled'), { slug: 'untitled', title: 'Untitled', year: null, runtime: null, poster: null, url: 'https://letterboxd.com/film/untitled/' });
});

test('lookUp: no such film is null; a refusal or a page without film details throws', async (t) => {
  let reply = () => new Response('', { status: 404 });
  answer(t, () => reply());
  assert.equal(await lookUp('nope'), null);
  reply = () => new Response('', { status: 403 });
  await assert.rejects(lookUp('dune'), /HTTP 403/);
  reply = () => new Response('<html>Just a moment…</html>');
  await assert.rejects(lookUp('dune'));
});
