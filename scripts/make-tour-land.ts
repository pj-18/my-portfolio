/**
 * Makes the hills and the coast under the trips at /tours/, from real elevation data.
 *
 *   npm run tours:land
 *
 * Run it after adding a trip somewhere new (the build stops and says so when a trip is off the
 * edge), and commit the result: src/assets/tours/land.webp, a picture whose brightness is height,
 * and land.json, which part of the world it is.
 *
 * The elevation is the public Terrain Tiles set on AWS (https://registry.opendata.aws/terrain-tiles/),
 * free to use with credit, which /tours/ gives at the bottom. Builds never call it.
 */
import sharp from 'sharp';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { bounds, type LngLat } from '../src/lib/geo.ts';
import { encodeHeight, mercator, type LandInfo } from '../src/lib/land.ts';
import { tourPoints, type Tour } from '../src/lib/tours.ts';

const TRIPS = new URL('../src/data/tours/', import.meta.url);
const OUT = new URL('../src/assets/tours/', import.meta.url);
const TILES = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';
/** Degrees of country around the outermost places. */
const MARGIN = 6;
/** The longer side of the picture, in pixels. */
const SIZE = 1100;
const TILE = 256;

const log = (message: string) => console.log(`[land] ${message}`);

const files = (await readdir(TRIPS)).filter((name) => name.endsWith('.json'));
const tours = await Promise.all(files.map(async (name) => JSON.parse(await readFile(new URL(name, TRIPS), 'utf8')) as Tour));
const [[w, s], [e, n]] = bounds(tours.flatMap(tourPoints));
const box: LandInfo['box'] = [
  [Math.floor(w - MARGIN), Math.floor(s - MARGIN)],
  [Math.ceil(e + MARGIN), Math.ceil(n + MARGIN)],
];

const [west, south] = mercator(box[0]);
const [east, north] = mercator(box[1]);
const long = Math.max(east - west, north - south);
const width = Math.round((SIZE * (east - west)) / long);
const height = Math.round((SIZE * (north - south)) / long);

// the coarsest tiles that still have a pixel for each of ours
const zoom = Math.min(12, Math.ceil(Math.log2((SIZE / long) * (360 / TILE))));
const perDegree = (TILE * 2 ** zoom) / 360;
const px = (lng: number) => (lng + 180) * perDegree;
const py = (merc: number) => (180 - merc) * perDegree;
const [left, up, right, down] = [Math.floor(px(west)), Math.floor(py(north)), Math.ceil(px(east)), Math.ceil(py(south))];
const [cols, rows] = [right - left, down - up];
log(`${box[0].join(', ')} to ${box[1].join(', ')}, from tiles at zoom ${zoom}`);

const metres = new Float32Array(cols * rows);
const wanted: LngLat[] = [];
for (let y = Math.floor(up / TILE); y * TILE < down; y++) for (let x = Math.floor(left / TILE); x * TILE < right; x++) wanted.push([x, y]);

async function tile([x, y]: LngLat) {
  const res = await fetch(`${TILES}/${zoom}/${x}/${y}.png`);
  if (!res.ok) throw new Error(`Tile ${zoom}/${x}/${y}: HTTP ${res.status}`);
  const { data, info } = await sharp(await res.arrayBuffer()).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  for (let j = 0; j < TILE; j++) {
    const row = y * TILE + j - up;
    if (row < 0 || row >= rows) continue;
    for (let i = 0; i < TILE; i++) {
      const col = x * TILE + i - left;
      if (col < 0 || col >= cols) continue;
      const at = (j * TILE + i) * info.channels;
      metres[row * cols + col] = data[at] * 256 + data[at + 1] + data[at + 2] / 256 - 32768;
    }
  }
}
// a few at a time: it's a free service
while (wanted.length) await Promise.all(wanted.splice(0, 8).map(tile));

/** The average of the source pixels under one of ours. */
const picture = new Float32Array(width * height);
for (let y = 0; y < height; y++) {
  const y0 = Math.floor((y / height) * rows);
  const y1 = Math.max(y0 + 1, Math.floor(((y + 1) / height) * rows));
  for (let x = 0; x < width; x++) {
    const x0 = Math.floor((x / width) * cols);
    const x1 = Math.max(x0 + 1, Math.floor(((x + 1) / width) * cols));
    let sum = 0;
    for (let j = y0; j < y1; j++) for (let i = x0; i < x1; i++) sum += metres[j * cols + i];
    picture[y * width + x] = sum / ((y1 - y0) * (x1 - x0));
  }
}
const top = Math.ceil(picture.reduce((a, b) => Math.max(a, b), 0));

await mkdir(OUT, { recursive: true });
const file = fileURLToPath(new URL('land.webp', OUT));
const { size } = await sharp(Uint8Array.from(picture, (m) => encodeHeight(m, top)), { raw: { width, height, channels: 1 } })
  .webp({ lossless: true, effort: 6 })
  .toFile(file);
const info: LandInfo = { box, top, width, height };
await writeFile(new URL('land.json', OUT), `${JSON.stringify(info)}\n`);
log(`${width}×${height}, highest ${top} m, ${(size / 1024).toFixed(0)} KB`);
