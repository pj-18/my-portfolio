/**
 * Reads your Letterboxd lists tagged "marathon" and works out which films you've watched, into
 * src/data/marathons.json.
 *
 * Letterboxd's rules keep bots off its tag pages, so lists are found another way: the ones in your
 * RSS feed (your 10 latest), the ones saved last time, and any named in `marathons` in
 * src/site.config.ts. Each is kept only if its own page shows the tag.
 *
 *   npm run marathons
 *   node scripts/sync-marathons.ts --if-missing   # only fetch when there is no data yet
 *
 * A film is watched if you've rated it in the list, it's in your saved diary, or your profile has a
 * page for it. Posters and "watched" answers are saved and not asked for again.
 *
 * It never fails a build: whatever can't be fetched keeps its last saved answer.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { site } from '../src/site.config.ts';
import type { Diary } from '../src/lib/letterboxd-types.ts';
import type { Franchise, MarathonFilm, Marathons } from '../src/lib/marathons-types.ts';
import { lookUp } from './up-next-shared.ts';

const OUT = new URL('../src/data/marathons.json', import.meta.url);
const DIARY = new URL('../src/data/letterboxd.json', import.meta.url);
const username = (process.env.LETTERBOXD_USER || site.letterboxd || '').trim();
const ifMissing = process.argv.includes('--if-missing');

const profile = `https://letterboxd.com/${encodeURIComponent(username)}`;
const TAG = 'marathon';
const PAGE_SIZE = 100; // films on one page of a list
const PAUSE = 400; // between requests, to go easy on Letterboxd
const log = (message: string) => console.log(`[marathons] ${message}`);

async function get(url: string) {
  await sleep(PAUSE);
  return fetch(url, {
    headers: { 'user-agent': 'Mozilla/5.0 (compatible; portfolio-build/1.0)', accept: 'text/html' },
    signal: AbortSignal.timeout(20_000),
  });
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (text: string) =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (!code.startsWith('#')) return NAMED[code.toLowerCase()] ?? match;
    const hex = code[1].toLowerCase() === 'x';
    return String.fromCodePoint(parseInt(code.slice(hex ? 2 : 1), hex ? 16 : 10));
  });

type Listed = Pick<MarathonFilm, 'slug' | 'title' | 'year' | 'rating'>;

/** The lists in your RSS feed. Empty if it can't be read. */
async function feedLists(): Promise<string[]> {
  try {
    const response = await get(`${profile}/rss/`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return [...(await response.text()).matchAll(/<link>[^<]*\/list\/([^/<]+)\/<\/link>/g)].map(([, slug]) => slug);
  } catch (error) {
    log(`couldn't read your RSS feed (${(error as Error).message})`);
    return [];
  }
}

/** Every film on a tagged list, in order. Null if there's no such list, or it isn't tagged. */
async function readList(slug: string): Promise<{ title: string; films: Listed[] } | null> {
  const films: Listed[] = [];
  let title = slug;
  for (let page = 1; ; page++) {
    const url = `${profile}/list/${encodeURIComponent(slug)}/${page > 1 ? `page/${page}/` : ''}`;
    const response = await get(url);
    if (response.status === 404 && page === 1) return null;
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const html = await response.text();
    if (page === 1 && !html.toLowerCase().includes(`href="/${username.toLowerCase()}/tag/${TAG}/lists/"`)) return null;
    if (page === 1) title = decode(html.match(/property="og:title" content="([^"]*)"/)?.[1] ?? slug);

    const items = html.split(/(?=<li class="posteritem)/).slice(1);
    for (const item of items) {
      const film = item.match(/data-item-slug="([^"]+)"/)?.[1];
      const name = decode(item.match(/data-item-name="([^"]+)"/)?.[1] ?? '');
      if (!film || !name) continue;
      const [, bare = name, year] = name.match(/^(.*) \((\d{4})\)$/) ?? [];
      // out of 10; 0 when unrated
      const rating = Number(item.match(/data-owner-rating="(\d+)"/)?.[1] ?? 0) / 2;
      films.push({ slug: film, title: bare, year: year ? Number(year) : null, rating: rating || null });
    }
    if (items.length < PAGE_SIZE) break;
  }
  // a list with no films we can read means the page has changed shape: don't overwrite good data
  if (!films.length) throw new Error('no films found on the page');
  return { title, films };
}

async function readJson<T>(url: URL): Promise<T | null> {
  try {
    return JSON.parse(await readFile(url, 'utf8')) as T;
  } catch {
    return null;
  }
}

let failures = 0;

/** Your profile has a page for every film you've logged. Null if we couldn't tell. */
async function hasProfilePage(slug: string): Promise<boolean | null> {
  // after a few refusals in a row, stop asking for this run
  if (failures >= 3) return null;
  try {
    const response = await get(`${profile}/film/${encodeURIComponent(slug)}/`);
    if (response.ok || response.status === 404) {
      failures = 0;
      return response.ok;
    }
    throw new Error(`HTTP ${response.status}`);
  } catch (error) {
    failures++;
    log(`couldn't check whether you've seen ${slug} (${(error as Error).message})`);
    return null;
  }
}

async function poster(slug: string): Promise<string | null> {
  try {
    await sleep(PAUSE);
    return (await lookUp(slug))?.poster ?? null;
  } catch (error) {
    log(`no poster for ${slug} yet (${(error as Error).message})`);
    return null;
  }
}

async function main() {
  const saved = await readJson<Marathons>(OUT);
  if (ifMissing && saved) return;

  const diary = await readJson<Diary>(DIARY);
  const inDiary = new Set(diary?.entries.map((e) => e.url.match(/\/film\/([^/]+)/)?.[1]));
  // what we already know about each film, whichever list it was on
  const known = new Map(saved?.franchises.flatMap((f) => f.films).map((film) => [film.slug, film]));
  const franchises: Franchise[] = [];

  // config first (that's the page order), then the ones already on the page, then anything new
  const candidates = username
    ? new Set([...site.marathons, ...(saved?.franchises.map((f) => f.slug) ?? []), ...(await feedLists())])
    : [];

  for (const slug of candidates) {
    const previous = saved?.franchises.find((f) => f.slug === slug);
    let list: Awaited<ReturnType<typeof readList>>;
    try {
      list = await readList(slug);
    } catch (error) {
      log(`couldn't read the list "${slug}" (${(error as Error).message})${previous ? ', keeping the last copy' : ''}`);
      if (previous) franchises.push(previous);
      continue;
    }
    if (!list) continue;

    const films: MarathonFilm[] = [];
    for (const film of list.films) {
      const before = known.get(film.slug);
      let watched: boolean | null = film.rating != null || inDiary.has(film.slug) || before?.watched === true;
      if (!watched) watched = (await hasProfilePage(film.slug)) ?? before?.watched ?? null;
      const entry = { ...film, poster: before?.poster ?? (await poster(film.slug)), watched };
      known.set(film.slug, entry);
      films.push(entry);
    }
    franchises.push({ slug, title: list.title, url: `${profile}/list/${slug}/`, films });
    log(`${list.title}: ${films.filter((f) => f.watched).length} of ${films.length} watched`);
  }

  if (!franchises.length) log(`no lists tagged "${TAG}" found`);

  await mkdir(new URL('.', OUT), { recursive: true });
  const data: Marathons = { fetchedAt: new Date().toISOString(), franchises };
  await writeFile(OUT, JSON.stringify(data, null, 2) + '\n', 'utf8');
}

try {
  await main();
} catch (error) {
  log(`${(error as Error).message}; keeping whatever was saved`);
}
