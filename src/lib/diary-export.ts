/** Reads the CSV files of a Letterboxd export (Settings → Data → Export your data) as diary entries. */
import type { DiaryEntry } from './letterboxd-types';

/** CSV with quoted fields, which can hold commas, line breaks and doubled quotes. One object per row. */
export function parseCsv(text: string, file: string, columns: string[]): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const source = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (source[i + 1] === '"') field += source[++i];
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',' || c === '\n') {
      row.push(field);
      field = '';
      if (c === '\n') {
        rows.push(row);
        row = [];
      }
    } else field += c;
  }
  if (quoted) throw new Error(`${file} ends in the middle of a quoted field`);
  if (field || row.length) rows.push([...row, field]);

  const header = rows.shift() ?? [];
  const missing = columns.filter((name) => !header.includes(name));
  if (missing.length) throw new Error(`${file} has no "${missing.join('", "')}" column`);
  return rows
    .filter((r) => r.some(Boolean))
    .map((r, i) => {
      if (r.length !== header.length) throw new Error(`${file}: row ${i + 1} has ${r.length} fields, not ${header.length}`);
      return Object.fromEntries(header.map((name, at) => [name, r[at]]));
    });
}

const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** A diary entry's boxd.it link is its number in base 62, with a "1" (for "diary entry") on the end. */
export function entryNumber(link: string): string {
  const code = link.match(/^https?:\/\/boxd\.it\/([0-9a-zA-Z]+)$/)?.[1];
  const value = code ? [...code].reduce((n, c) => n * 62n + BigInt(DIGITS.indexOf(c)), 0n) : 0n;
  if (value % 10n !== 1n) throw new Error(`"${link}" isn't a diary entry's link`);
  return String(value / 10n);
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' };

/** Takes HTML tags out, again and again until there are none: removing one can leave another behind ("<<b>i>"). */
export function withoutTags(html: string): string {
  let text = html;
  let before: string;
  do {
    before = text;
    text = text.replace(/<\/?[a-z][^>]*>/gi, '');
  } while (text !== before);
  return text;
}

/** A review as plain-text paragraphs, like the ones from the feed. */
export const reviewParagraphs = (review: string) =>
  withoutTags(review.replace(/<br\s*\/?>/gi, '\n'))
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, name: string) => ENTITIES[name])
    .split(/\n\s*\n/)
    .map((p) => p.replace(/[ \t]*\n[ \t]*/g, '\n').trim())
    .filter(Boolean);

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Every diary entry in the export. It has no posters, and the link is a short one: scripts/fill-posters.ts finds both. */
export function exportEntries(files: { diary: string; reviews: string; likes: string }): DiaryEntry[] {
  const film = ['Name', 'Year', 'Letterboxd URI'];
  const log = [...film, 'Date', 'Rating', 'Rewatch', 'Watched Date'];
  const diary = parseCsv(files.diary, 'diary.csv', log);
  const reviews = parseCsv(files.reviews, 'reviews.csv', [...film, 'Review']);
  const likes = parseCsv(files.likes, 'likes/films.csv', film);

  const reviewOf = new Map(reviews.map((r) => [r['Letterboxd URI'], reviewParagraphs(r.Review)]));
  const liked = new Set(likes.map((r) => `${r.Name}|${r.Year}`));

  return diary.map((r) => {
    const url = r['Letterboxd URI'];
    const review = reviewOf.get(url);
    if (!DATE.test(r.Date) || !DATE.test(r['Watched Date'])) throw new Error(`diary.csv: "${r.Name}" has no date`);
    return {
      id: `letterboxd-${review ? 'review' : 'watch'}-${entryNumber(url)}`,
      kind: review ? 'review' : 'watch',
      title: r.Name,
      year: Number(r.Year) || null,
      rating: Number(r.Rating) || null,
      liked: liked.has(`${r.Name}|${r.Year}`),
      rewatch: r.Rewatch === 'Yes',
      watched: r['Watched Date'],
      published: `${r.Date}T00:00:00.000Z`,
      url,
      poster: null,
      review: review ?? [],
      spoilers: false,
      tmdb: null,
    };
  });
}
