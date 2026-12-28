/**
 * Matching songs and artists across Last.fm, Apple Music and Deezer, which spell and credit them
 * differently. Used by scripts/sync-music.ts, which does the fetching.
 */
import type { MusicTrack } from './music-types.ts';

/** Drop the bits that differ between services: "(From “RRR”)", " - Remastered", "feat. …". */
export const strip = (text: string) =>
  text
    .replace(/\(.*?\)|\[.*?\]/g, ' ')
    .replace(/\s+[-–—]\s+.*$/, ' ')
    .replace(/\s(?:feat\.?|ft\.?|featuring)\s.*$/i, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Comparable form: no accents or marks, lower case, letters and digits only (any script). */
export const norm = (text: string) =>
  strip(text)
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

export const lower = (text: string) => text.trim().toLowerCase();

export const splitArtists = (artist: string) =>
  artist
    .split(/\s*(?:,|&|\+|;|\/|\bfeat\.?|\bft\.?|\bfeaturing\b|\bwith\b|\band\b|\bx\b)\s*/i)
    .map((part) => part.trim())
    .filter(Boolean);

const STOP = new Set(['the', 'and', 'with', 'feat', 'from', 'band', 'music', 'orchestra']);
const tokens = (text: string) => new Set(norm(text).split(' ').filter((t) => t.length > 3 && !STOP.has(t)));

function sameArtist(a: string, b: string) {
  const x = norm(a);
  const y = norm(b);
  if (!x || !y) return false;
  if (x.includes(y) || y.includes(x)) return true;
  const theirs = tokens(b);
  return [...tokens(a)].some((t) => theirs.has(t));
}

function sameTitle(a: string, b: string) {
  const x = norm(a);
  const y = norm(b);
  return !!x && !!y && (x === y || x.startsWith(`${y} `) || y.startsWith(`${x} `));
}

const VARIANT = /\b(remix|live|karaoke|instrumental|cover|sped up|slowed|reverb|lo-?fi|8d|acoustic|unplugged|reprise)\b/i;

// the " x " in "Lil Nas X & Jack Harlow" is part of a name
const COLLAB = /\s*(?:,|&|\+|;|\/\/|\bfeat\.?\s|\bft\.?\s|\bfeaturing\b|\svs\.?\s|\sx\s(?!\s*(?:&|feat|ft\b)))\s*/i;
/**
 * Apple Music credits a collab as one artist ("A & B"). For the artist chart each person gets their own
 * entry, so this splits on "&", commas, "feat." and a spaced "x". Names in `keepTogether`, in lower case,
 * stay whole ("simon & garfunkel"). Songs keep their full credit.
 */
export const people = (credit: string, keepTogether: Set<string>) =>
  keepTogether.has(lower(credit)) ? [credit] : credit.split(COLLAB).map((part) => part.trim()).filter(Boolean);

export type AppleSong = {
  trackName: string;
  artistName: string;
  artworkUrl100?: string;
  previewUrl?: string;
  trackViewUrl?: string;
};

/** The search result that is really this song: same title, same artist, and a remix only if that's what was played. */
export function bestMatch(song: MusicTrack, results: AppleSong[]) {
  const lead = splitArtists(song.artist)[0] ?? song.artist;
  const isVariant = VARIANT.test(song.name);
  let best: AppleSong | null = null;
  let bestScore = -Infinity;
  for (const [i, result] of results.entries()) {
    if (!sameTitle(song.name, result.trackName) || !sameArtist(song.artist, result.artistName)) continue;
    const score =
      // Scrobbles from Apple Music carry Apple's exact title, so an exact match is the very same release.
      (lower(song.name) === lower(result.trackName) ? 2 : 0) +
      (norm(song.name) === norm(result.trackName) ? 2 : 0) +
      (sameArtist(lead, result.artistName) ? 1 : 0) +
      // the artist exactly, rather than a duet or a cover credited to someone else as well
      (norm(song.artist) === norm(result.artistName) ? 1 : 0) -
      (isVariant !== VARIANT.test(result.trackName) ? 3 : 0) -
      i * 0.01;
    if (score > bestScore) {
      best = result;
      bestScore = score;
    }
  }
  return best;
}

/** The same for one song however it's written. `norm` would drop "(Remix)", so a variant goes by its full name. */
export const songKey = ({ artist, name }: { artist: string; name: string }) =>
  `${norm(artist)}|${VARIANT.test(name) ? lower(name) : norm(name)}`;
