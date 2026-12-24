import type { Diary } from './letterboxd-types';

interface FeedItem {
  id: string;
  published: string;
}

/** The number in a guid. Adding a review turns "letterboxd-watch-1" into "letterboxd-review-1". */
const key = (item: FeedItem) => item.id.match(/\d+$/)?.[0] ?? item.id;

/**
 * The feed holds your latest items by publish date. So a saved item that's missing from it is either
 * older than everything in it (keep it), or was deleted from Letterboxd (drop it).
 */
function mergeItems<T extends FeedItem>(saved: T[], fresh: T[]): T[] {
  if (!fresh.length) return saved;
  const inFeed = new Set(fresh.map(key));
  const oldest = fresh.reduce((min, item) => (item.published < min ? item.published : min), fresh[0].published);
  return [...fresh, ...saved.filter((item) => !inFeed.has(key(item)) && item.published < oldest)];
}

/** The fresh feed plus everything saved from before it, newest first. */
export function mergeDiary(saved: Diary | null, fresh: Diary): Diary {
  if (!saved || saved.username.toLowerCase() !== fresh.username.toLowerCase()) return fresh;
  return {
    ...fresh,
    entries: mergeItems(saved.entries, fresh.entries).sort(
      (a, b) => b.watched.localeCompare(a.watched) || b.published.localeCompare(a.published),
    ),
    lists: mergeItems(saved.lists, fresh.lists),
  };
}
