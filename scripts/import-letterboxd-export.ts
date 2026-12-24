/**
 * Adds a Letterboxd export to the saved diary, src/data/letterboxd.json. The RSS feed only holds your
 * latest entries; the export has them all.
 *
 *   npm run films:import -- export     # the unzipped folder
 *
 * Get it from letterboxd.com → Settings → Data → Export your data. Entries already saved are kept as
 * they are (they have posters); only missing ones are added, so it's safe to run again. Don't commit
 * the export: profile.csv has your name and email.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { site } from '../src/site.config.ts';
import { exportEntries } from '../src/lib/diary-export.ts';
import { byNewest, entryKey, parseDiary } from '../src/lib/diary-merge.ts';
import type { Diary, DiaryEntry } from '../src/lib/letterboxd-types.ts';

const OUT = new URL('../src/data/letterboxd.json', import.meta.url);
const folder = process.argv[2];

async function readSaved(): Promise<Diary> {
  let text: string;
  try {
    text = await readFile(OUT, 'utf8');
  } catch {
    const username = site.letterboxd;
    return { username, name: username, profile: `https://letterboxd.com/${username}/`, fetchedAt: null, entries: [], lists: [] };
  }
  return parseDiary(text);
}

const perYear = (entries: DiaryEntry[]) => {
  const count: Record<string, number> = {};
  for (const e of entries) count[e.watched.slice(0, 4)] = (count[e.watched.slice(0, 4)] ?? 0) + 1;
  return count;
};

try {
  if (!folder) throw new Error('say which folder the export is in: npm run films:import -- export');
  const read = (file: string) => readFile(join(folder, file), 'utf8');
  const exported = exportEntries({
    diary: await read('diary.csv'),
    reviews: await read('reviews.csv'),
    likes: await read('likes/films.csv'),
  });
  const saved = await readSaved();
  const have = new Set(saved.entries.map(entryKey));
  const missing = exported.filter((e) => !have.has(entryKey(e)));
  const entries = [...saved.entries, ...missing].sort(byNewest);
  if (missing.length) await writeFile(OUT, JSON.stringify({ ...saved, entries }, null, 2) + '\n', 'utf8');

  console.log(`[films] added ${missing.length} of the export's ${exported.length} entries; ${entries.length} saved in all`);
  const [inExport, now] = [perYear(exported), perYear(entries)];
  console.table(Object.fromEntries(Object.keys(now).map((y) => [y, { export: inExport[y] ?? 0, saved: now[y] }])));
} catch (error) {
  console.error(`[films] nothing imported: ${(error as Error).message}`);
  process.exitCode = 1;
}
