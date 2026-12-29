/**
 * Pulls a public Letterboxd RSS feed into src/data/letterboxd.json.
 *
 * The feed only holds your latest few entries (it went from 50 to 10 in December 2026), so each
 * fetch is merged into the saved copy: older entries and lists stay. The full history is kept on the
 * `data` branch (see pull-diary.ts and store-diary.ts).
 *
 *   npm run films                         # username from src/site.config.ts
 *   LETTERBOXD_USER=someone npm run films  # or override it
 *   node scripts/sync-letterboxd.ts --if-missing   # only fetch when there is no data yet
 *
 * It never fails a build. If the feed can't be fetched or parsed, the last good
 * copy stays in place, and an empty diary is written if there is no copy at all.
 */
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { site } from '../src/site.config.ts';
import { mergeDiary, parseDiary } from '../src/lib/diary-merge.ts';
import { parseFeed } from '../src/lib/letterboxd-feed.ts';
import type { Diary } from '../src/lib/letterboxd-types.ts';

const OUT = new URL('../src/data/letterboxd.json', import.meta.url);
const username = (process.env.LETTERBOXD_USER || site.letterboxd || '').trim();
const ifMissing = process.argv.includes('--if-missing');

async function exists(url: URL) {
  try {
    await access(url);
    return true;
  } catch {
    return false;
  }
}

/** The last good copy, or null if there is none or it can't be read. */
async function readSaved(): Promise<Diary | null> {
  if (!(await exists(OUT))) return null;
  try {
    return parseDiary(await readFile(OUT, 'utf8'));
  } catch (error) {
    console.warn(`[films] couldn't read the saved diary (${(error as Error).message}), starting afresh`);
    return null;
  }
}

async function save(diary: Diary) {
  await mkdir(new URL('.', OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(diary, null, 2) + '\n', 'utf8');
}

async function keepLastGoodCopy(reason: string) {
  console.warn(`[films] ${reason}`);
  if (await exists(OUT)) {
    console.warn('[films] keeping the last good copy of src/data/letterboxd.json');
    return;
  }
  console.warn('[films] no copy yet, writing an empty diary so the build can carry on');
  await save({
    username,
    name: username,
    profile: username ? `https://letterboxd.com/${username}/` : 'https://letterboxd.com/',
    fetchedAt: null,
    entries: [],
    lists: [],
  });
}

async function main() {
  if (ifMissing && (await exists(OUT))) return;
  if (!username) return keepLastGoodCopy('no Letterboxd username in src/site.config.ts');

  const feed = `https://letterboxd.com/${encodeURIComponent(username)}/rss/`;
  let xml: string;
  try {
    const response = await fetch(feed, {
      headers: {
        'user-agent': 'Mozilla/5.0 (compatible; portfolio-build/1.0)',
        accept: 'application/rss+xml, application/xml;q=0.9, */*;q=0.1',
      },
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    xml = await response.text();
  } catch (error) {
    return keepLastGoodCopy(`couldn't fetch ${feed} (${(error as Error).message})`);
  }

  const fresh = parseFeed(xml, username);
  if (!fresh.entries.length && !fresh.lists.length) {
    return keepLastGoodCopy(`the feed for @${username} had no diary entries or lists`);
  }
  const diary = mergeDiary(await readSaved(), fresh);
  await save(diary);
  const reviews = diary.entries.filter((e) => e.kind === 'review').length;
  console.log(
    `[films] @${username}: ${diary.entries.length} diary entries (${reviews} reviews), ${diary.lists.length} lists` +
      ` (the feed had ${fresh.entries.length} and ${fresh.lists.length})`,
  );
}

await main();
