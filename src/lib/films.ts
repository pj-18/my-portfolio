import raw from '../data/letterboxd.json';
import { site } from '../site.config';
import type { Diary, DiaryEntry } from './letterboxd-types';

export type { DiaryEntry, FilmList } from './letterboxd-types';

export const diary = raw as Diary;
export const entries: DiaryEntry[] = diary.entries;
export const latest = entries[0] ?? null;

/** The year the numbers and the graph cover: this year, once it has a film (so January never starts blank). */
export const year = latest?.watched.slice(0, 4) ?? null;
export const yearEntries = entries.filter((e) => e.watched.slice(0, 4) === year);

/** The diary strip opens on these. */
export const recent = entries.slice(0, 10);

const rated = yearEntries.filter((e) => e.rating != null);

export const stats = {
  logged: yearEntries.length,
  reviews: yearEntries.filter((e) => e.kind === 'review').length,
  liked: yearEntries.filter((e) => e.liked).length,
  rewatches: yearEntries.filter((e) => e.rewatch).length,
  average: rated.length ? rated.reduce((sum, e) => sum + (e.rating ?? 0), 0) / rated.length : null,
  since: yearEntries.at(-1)?.watched ?? null,
};

/** The year's ratings in ten buckets, ½★ … ★★★★★, like the histogram on a Letterboxd profile. */
export const histogram = Array.from({ length: 10 }, (_, i) => {
  const rating = (i + 1) / 2;
  return { rating, count: rated.filter((e) => e.rating === rating).length };
});
export const histogramPeak = Math.max(1, ...histogram.map((h) => h.count));

export function verdict(average: number | null): string {
  if (average == null) return '';
  if (average < 2.5) return 'a brutal critic';
  if (average < 3.2) return 'a tough crowd';
  if (average < 3.8) return 'a fair judge';
  return 'easy to please';
}

const words = (e: DiaryEntry) => e.review.join(' ').length;

/** The review that gets the full poster treatment: highest rated of the longer ones. */
export const pick: DiaryEntry | null = (() => {
  const reviews = entries.filter((e) => e.kind === 'review' && e.review.length && e.rating != null);
  const long = reviews.filter((e) => words(e) >= 120);
  const pool = long.length ? long : reviews;
  return (
    [...pool].sort(
      (a, b) =>
        (b.rating ?? 0) - (a.rating ?? 0) || Number(b.liked) - Number(a.liked) || b.watched.localeCompare(a.watched),
    )[0] ?? null
  );
})();

const hidden = new Set(site.hideFromQuotes.map((t) => t.toLowerCase()));

/** Short single-paragraph reviews: the ticker of one-liners. */
export const oneLiners = entries
  .filter(
    (e) =>
      e.kind === 'review' &&
      e.review.length === 1 &&
      e.review[0].length <= 110 &&
      e.id !== pick?.id &&
      !e.spoilers &&
      !hidden.has(e.title.toLowerCase()),
  )
  .map((e) => ({ quote: e.review[0].replace(/\s*\n\s*/g, ' '), entry: e }));

export const lists = diary.lists.slice(0, 6);

/**
 * Letterboxd serves every poster at a few standard sizes (35, 70, 150, 230, 300, 460 and 600 px
 * wide; in-between widths like 100 give a 403). Build a srcset from the feed's URL out of the
 * `widths` asked for: small posters pass smaller ones. `src`, for browsers without srcset, is the second.
 */
export function poster(url: string | null, widths: number[] = [150, 300, 460, 600]) {
  if (!url) return null;
  const size = /-0-\d+-0-\d+-crop/;
  if (!size.test(url)) return { src: url, srcset: undefined };
  const at = (w: number) => url.replace(size, `-0-${w}-0-${Math.round(w * 1.5)}-crop`);
  return { src: at(widths[Math.min(1, widths.length - 1)]), srcset: widths.map((w) => `${at(w)} ${w}w`).join(', ') };
}

/** From your diary entry to the film's own Letterboxd page. */
export const filmUrl = (e: DiaryEntry) => e.url.replace(/letterboxd\.com\/[^/]+\/film\//, 'letterboxd.com/film/');

/** Films worth recommending for the post-credits "spin the reel". */
export const recommendations = (() => {
  const seen = new Set<string>();
  return entries.filter((e) => {
    if (!e.poster || !(e.liked || (e.rating ?? 0) >= 3.5) || seen.has(e.title)) return false;
    seen.add(e.title);
    return true;
  });
})();
