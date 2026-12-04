/**
 * Renders public/favicon.svg into the two icons browsers ask for without being told:
 *
 *   public/apple-touch-icon.png  180×180, for iPhone and iPad home screens
 *   public/favicon.ico           16, 32 and 48 px, for older browsers and tools that only try /favicon.ico
 *
 *   npm run icons
 *
 * Run it again after changing the logo. Both files are committed, so a normal build never needs it.
 */
import sharp from 'sharp';
import { readFile, writeFile } from 'node:fs/promises';

const SOURCE = new URL('../public/favicon.svg', import.meta.url);
const TOUCH = new URL('../public/apple-touch-icon.png', import.meta.url);
const ICO = new URL('../public/favicon.ico', import.meta.url);

const svg = await readFile(SOURCE, 'utf8');

/** The logo as a PNG, `size` px square. Rendered at a high density so small sizes stay crisp. */
const png = (source: string, size: number) =>
  sharp(Buffer.from(source), { density: Math.max(72, (72 * size * 4) / 64) })
    .resize(size, size)
    .png({ compressionLevel: 9 })
    .toBuffer();

// iOS rounds the corners itself and fills anything transparent with black, so the touch icon is
// a full square: the same drawing without the rounded background.
const square = svg.replace(/\s+rx="[\d.]+"/, '');
if (square === svg) throw new Error('favicon.svg: expected a rounded background rect (rx="…") to square off');
const touch = await png(square, 180);
await writeFile(TOUCH, touch);

/**
 * An .ico file is a small directory followed by the images. Since Windows Vista each image may
 * simply be a PNG, which every browser reads.
 */
const sizes = [16, 32, 48];
const images = await Promise.all(sizes.map((size) => png(svg, size)));
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0); // reserved
header.writeUInt16LE(1, 2); // 1 = icon
header.writeUInt16LE(images.length, 4);
let offset = header.length + 16 * images.length;
const entries = images.map((image, i) => {
  const entry = Buffer.alloc(16);
  entry.writeUInt8(sizes[i] % 256, 0); // width (0 would mean 256)
  entry.writeUInt8(sizes[i] % 256, 1); // height
  entry.writeUInt8(0, 2); // no palette
  entry.writeUInt8(0, 3); // reserved
  entry.writeUInt16LE(1, 4); // colour planes
  entry.writeUInt16LE(32, 6); // bits per pixel
  entry.writeUInt32LE(image.length, 8);
  entry.writeUInt32LE(offset, 12);
  offset += image.length;
  return entry;
});
const ico = Buffer.concat([header, ...entries, ...images]);
await writeFile(ICO, ico);

console.log(`public/apple-touch-icon.png  180×180  ${(touch.length / 1024).toFixed(1)} kB`);
console.log(`public/favicon.ico  ${sizes.join(', ')} px  ${(ico.length / 1024).toFixed(1)} kB`);
