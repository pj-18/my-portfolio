/**
 * Copies the full diary from the `data` branch into src/data/letterboxd.json, replacing what's there.
 *
 *   npm run films:pull
 *
 * Deploys start with this. It fails if the branch can't be read: better no deploy than one with
 * only the few films in the feed.
 */
import { execFileSync } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import { parseDiary } from '../src/lib/diary-merge.ts';

const OUT = new URL('../src/data/letterboxd.json', import.meta.url);
const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

git('fetch', '--quiet', 'origin', 'data');
const text = git('show', 'FETCH_HEAD:letterboxd.json');
const { entries } = parseDiary(text);
await writeFile(OUT, text, 'utf8');
console.log(`[films] ${entries.length} diary entries from the data branch`);
