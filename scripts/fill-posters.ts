/**
 * Finds the posters that src/data/letterboxd.json is missing. Films from a Letterboxd export come
 * without one (see import-letterboxd-export.ts), and with a short link in place of the entry's address.
 *
 *   npm run films:posters        # or tick "Find missing posters" in the Refresh films workflow
 *
 * Newest films first, one request at a time. If Letterboxd keeps refusing it stops, keeps what it
 * found, and the next run carries on from there.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseDiary } from '../src/lib/diary-merge.ts';
import { filmPageSlug, followShortLink, lookUp } from './up-next-shared.ts';

const FILE = new URL('../src/data/letterboxd.json', import.meta.url);
const PAUSE = 300;
const GIVE_UP = 5; // refusals in a row

const diary = parseDiary(await readFile(FILE, 'utf8'));
const posters = new Map<string, string | null>();
for (const e of diary.entries) {
  const slug = filmPageSlug(e.url);
  if (slug && e.poster) posters.set(slug, e.poster);
}

const todo = diary.entries.filter((e) => !e.poster);
let found = 0;
let failures = 0;
for (const entry of todo) {
  try {
    if (!filmPageSlug(entry.url)) {
      await sleep(PAUSE);
      const url = await followShortLink(entry.url);
      if (!filmPageSlug(url)) throw new Error(`${entry.url} doesn't lead to a film`);
      entry.url = url;
    }
    const slug = filmPageSlug(entry.url)!;
    if (!posters.has(slug)) {
      await sleep(PAUSE);
      posters.set(slug, (await lookUp(slug))?.poster ?? null);
    }
    entry.poster = posters.get(slug) ?? null;
    if (entry.poster) found++;
    failures = 0;
  } catch (error) {
    console.warn(`[posters] ${entry.title}: ${(error as Error).message}`);
    if (++failures >= GIVE_UP) {
      console.warn(`[posters] ${GIVE_UP} in a row failed, stopping here. Run it again later for the rest.`);
      break;
    }
  }
}

if (todo.length) await writeFile(FILE, JSON.stringify(diary, null, 2) + '\n', 'utf8');
console.log(`[posters] found ${found} of ${todo.length} missing posters`);
