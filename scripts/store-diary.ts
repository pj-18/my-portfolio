/**
 * Puts the freshly synced diary (src/data/letterboxd.json) into the copy kept on the `data` branch,
 * but only if an entry was added, edited or deleted. Prints a commit message if so, and nothing if not.
 *
 *   node scripts/store-diary.ts stored/letterboxd.json
 *
 * The stored copy is the only full history, so this stops rather than write anything doubtful:
 * a copy it can't read, or a change that would lose films from past years.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { changeMessage, diaryChange, parseDiary } from '../src/lib/diary-merge.ts';

const FRESH = new URL('../src/data/letterboxd.json', import.meta.url);
const stored = process.argv[2];

try {
  if (!stored) throw new Error('say which file holds the stored copy');
  const before = parseDiary(await readFile(stored, 'utf8'));
  const text = await readFile(FRESH, 'utf8');
  const change = diaryChange(before, parseDiary(text));
  if (change.lost.length) {
    throw new Error(`it would lose ${change.lost.length} past entries, such as "${change.lost[0].title}" (${change.lost[0].watched})`);
  }
  const message = changeMessage(change);
  if (message) {
    await writeFile(stored, text, 'utf8');
    console.log(message);
  } else {
    console.error('[films] nothing new to store');
  }
} catch (error) {
  console.error(`[films] left the stored diary alone: ${(error as Error).message}`);
  process.exitCode = 1;
}
