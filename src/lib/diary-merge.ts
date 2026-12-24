import type { Diary, DiaryEntry } from './letterboxd-types';

/** The number in a guid. Adding a review turns "letterboxd-watch-1" into "letterboxd-review-1". */
export const entryKey = (item: { id: string }) => item.id.match(/\d+$/)?.[0] ?? item.id;

const yearOf = (entry: DiaryEntry) => entry.watched.slice(0, 4);
const newestYear = (entries: DiaryEntry[]) => entries.reduce((max, e) => (yearOf(e) > max ? yearOf(e) : max), '');

/** Diary order: last watched first, and for the same day, last logged first. */
export const byNewest = (a: DiaryEntry, b: DiaryEntry) =>
  b.watched.localeCompare(a.watched) ||
  b.published.localeCompare(a.published) ||
  Number(entryKey(b)) - Number(entryKey(a));

/** The saved items that aren't in the feed. */
function notIn<T extends { id: string }>(fresh: T[], saved: T[]): T[] {
  const inFeed = new Set(fresh.map(entryKey));
  return saved.filter((item) => !inFeed.has(entryKey(item)));
}

/**
 * The fresh feed plus what was saved before, newest first.
 *
 * The feed holds your latest entries by publish date. So a saved entry that's missing from it is
 * either older than everything in it (keep it), or was deleted from Letterboxd (drop it, but never one
 * from a past year). Lists don't come in date order, so there's no telling: they're all kept.
 */
export function mergeDiary(saved: Diary | null, fresh: Diary): Diary {
  if (!saved || saved.username.toLowerCase() !== fresh.username.toLowerCase()) return fresh;
  const thisYear = newestYear(fresh.entries);
  const oldest = fresh.entries.reduce((min, e) => (!min || e.published < min ? e.published : min), '');
  const posters = new Map(saved.entries.map((e) => [entryKey(e), e.poster]));
  const latest = fresh.entries.map((e) => ({ ...e, poster: e.poster ?? posters.get(entryKey(e)) ?? null }));
  const earlier = notIn(latest, saved.entries).filter((e) => !oldest || e.published < oldest || yearOf(e) < thisYear);
  return {
    ...fresh,
    entries: [...latest, ...earlier].sort(byNewest),
    lists: [...fresh.lists, ...notIn(fresh.lists, saved.lists)],
  };
}

export interface DiaryChange {
  added: DiaryEntry[];
  edited: DiaryEntry[];
  removed: DiaryEntry[];
  /** The removed ones from before this year. There should never be any. */
  lost: DiaryEntry[];
}

/** An entry as text, to compare two copies. The "?v=…" on a poster's address changes by itself, so it's left out. */
const fingerprint = (e: DiaryEntry) =>
  JSON.stringify([
    e.id, e.kind, e.title, e.year, e.rating, e.liked, e.rewatch, e.watched, e.published, e.url,
    e.poster?.replace(/\?.*$/, '') ?? null, e.review, e.spoilers, e.tmdb,
  ]);

/** What's different between two copies of the diary's entries. When it was fetched and the lists don't count. */
export function diaryChange(before: Diary, after: Diary): DiaryChange {
  const old = new Map(before.entries.map((e) => [entryKey(e), e]));
  const kept = new Set(after.entries.map(entryKey));
  const thisYear = newestYear(after.entries);
  const removed = before.entries.filter((e) => !kept.has(entryKey(e)));
  return {
    added: after.entries.filter((e) => !old.has(entryKey(e))),
    edited: after.entries.filter((e) => {
      const was = old.get(entryKey(e));
      return was != null && fingerprint(was) !== fingerprint(e);
    }),
    removed,
    lost: removed.filter((e) => !thisYear || yearOf(e) < thisYear),
  };
}

const films = (n: number) => `${n} ${n === 1 ? 'film' : 'films'}`;
const names = (entries: DiaryEntry[]) =>
  entries.slice(0, 5).map((e) => e.title.replace(/\s+/g, ' ')).join(', ') +
  (entries.length > 5 ? ` and ${entries.length - 5} more` : '');

/** A commit message for a change, or null if there's nothing to commit. */
export function changeMessage({ added, edited, removed }: DiaryChange): string | null {
  const parts = [
    added.length && `add ${films(added.length)} (${names(added)})`,
    edited.length && `update ${films(edited.length)} (${names(edited)})`,
    removed.length && `remove ${films(removed.length)} (${names(removed)})`,
  ].filter((part): part is string => !!part);
  if (!parts.length) return null;
  const text = parts.join(', ');
  return text[0].toUpperCase() + text.slice(1);
}

/** Reads a saved copy's text, or throws if it isn't a diary. */
export function parseDiary(text: string): Diary {
  const diary = JSON.parse(text) as Diary | null;
  if (typeof diary?.username !== 'string' || !Array.isArray(diary.entries) || !Array.isArray(diary.lists)) {
    throw new Error("it isn't a saved diary");
  }
  return diary;
}
