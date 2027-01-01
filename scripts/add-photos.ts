/**
 * Turns the full-size photos in originals/ (ignored by git) into the copies the site is built
 * from: src/photos/<name>.jpg, 2400 px on the long edge, with the camera settings and nothing
 * else. The repository is public, and an original can hold GPS and serial numbers.
 *
 *   npm run photos:add             # add the new ones
 *   npm run photos:add -- --force  # redo the ones already there as well
 *
 * New photos go to the end of src/photos/photos.json, with the title, caption and location from
 * Lightroom if they were set. Captions already in that file are never changed.
 */
import exifr from 'exifr';
import sharp from 'sharp';
import { access, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { cameraExif, shutter } from '../src/lib/photo-exif.ts';

type Caption = { title?: string; place?: string; alt?: string; date?: string; hidden?: boolean };

const FROM = new URL('../originals/', import.meta.url);
const TO = new URL('../src/photos/', import.meta.url);
const CAPTIONS = new URL('photos.json', TO);
const LONG_EDGE = 2400;
const READABLE = /\.(jpe?g|png|webp|avif|tiff?)$/i;
const NEEDS_EXPORT = /\.(heic|heif|hif|dng|raf|arw|cr2|cr3|nef|orf|rw2|pef)$/i;

const force = process.argv.includes('--force');
const log = (message: string) => console.log(`[photos] ${message}`);
const warn = (message: string) => console.warn(`[photos] ${message}`);

const exists = (url: URL) =>
  access(url).then(
    () => true,
    () => false,
  );

const slug = (file: string) =>
  path
    .parse(file)
    .name.normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'photo';

const word = (value: unknown) => (typeof value === 'string' && value.trim()) || undefined;

/** Reads one original: the picture for the site, its caption and what's still missing. */
async function develop(file: string) {
  const original = await readFile(new URL(encodeURIComponent(file), FROM));
  const raw: Record<string, any> =
    (await exifr
      .parse(original, { tiff: true, exif: true, iptc: true, gps: false, xmp: false, reviveValues: false })
      .catch(() => null)) ?? {};

  const { data, info } = await sharp(original)
    .autoOrient()
    .resize(LONG_EDGE, LONG_EDGE, { fit: 'inside', withoutEnlargement: true })
    .toColourspace('srgb')
    .withExif(cameraExif(raw))
    .jpeg({ quality: 88, mozjpeg: true })
    .toBuffer({ resolveWithObject: true });

  const caption: Caption = {
    title: word(raw.ObjectName),
    place: [raw.Sublocation, raw.City, raw.Country].map(word).filter(Boolean).join(', ') || undefined,
    alt: word(raw.Caption),
  };
  const settings: [string, string | null | undefined][] = [
    ['camera', word(raw.Model)],
    ['focal length', raw.FocalLength && `${Number(raw.FocalLength.toFixed(1))}mm`],
    ['aperture', raw.FNumber && `f/${Number(raw.FNumber.toFixed(1))}`],
    ['shutter speed', shutter(raw.ExposureTime)],
    ['ISO', raw.ISO && `ISO ${raw.ISO}`],
  ];
  return { data, info, caption, settings };
}

const files = (await readdir(FROM).catch(() => [])).filter((file) => !file.startsWith('.')).sort();
const photos = files.filter((file) => READABLE.test(file));

for (const file of files.filter((name) => NEEDS_EXPORT.test(name))) {
  warn(`${file}: can't be read here. Export it as a JPEG with its metadata, and add that instead`);
  process.exitCode = 1;
}
if (!photos.length) {
  await mkdir(FROM, { recursive: true });
  log('nothing to add: put your full-size JPEGs in originals/ and run this again');
}

const captions: Record<string, Caption> = (await exists(CAPTIONS)) ? JSON.parse(await readFile(CAPTIONS, 'utf8')) : {};
const taken = new Map<string, string>();
let added = 0;

for (const file of photos) {
  const name = `${slug(file)}.jpg`;
  const target = new URL(name, TO);
  const twin = taken.get(name);
  if (twin) {
    warn(`${file}: skipped, because it would get the same name as ${twin} (${name}). Rename one of them`);
    process.exitCode = 1;
    continue;
  }
  taken.set(name, file);
  if (!force && (await exists(target))) {
    log(`${name} is already there, leaving it alone`);
    continue;
  }

  try {
    const { data, info, caption, settings } = await develop(file);
    await writeFile(target, data);
    captions[name] ??= caption;
    // after each photo, so that stopping halfway loses nothing
    await writeFile(CAPTIONS, JSON.stringify(captions, null, 2) + '\n', 'utf8');
    added++;

    const found = settings.flatMap(([, value]) => value || []);
    log(`${name}: ${info.width}×${info.height}, ${Math.round(info.size / 1024)} kB, ${found.join(' · ') || 'no camera settings'}`);
    const missing = settings.filter(([, value]) => !value).map(([label]) => label);
    if (missing.length) warn(`  not in the file: ${missing.join(', ')}`);
    const unwritten = (['title', 'place', 'alt'] as const).filter((key) => !captions[name][key]);
    if (unwritten.length) warn(`  to fill in in src/photos/photos.json: ${unwritten.join(', ')}`);
  } catch (error) {
    warn(`${file}: skipped (${error instanceof Error ? error.message : error})`);
    process.exitCode = 1;
  }
}

if (added) log(`added ${added} photo${added === 1 ? '' : 's'}. Captions and order are in src/photos/photos.json`);
