/** Build time only: what the film at /tours/ needs to draw every trip as a line over the land. */
import sharp from 'sharp';
import { join } from 'node:path';
import land from '../assets/tours/land.json';
import { along, haversine, measure, type LngLat } from './geo';
import { decodeHeight, onLand, type LandInfo } from './land';
import { dayPath, isTold, type Accent, type Place, type Tour } from './tours';

/** Across the land from the left and from the top, 0 to 1, and metres above the sea. */
export type Spot = [number, number, number];

export interface Stretch {
  accent: Accent;
  /** First and last point of the line. */
  from: number;
  to: number;
  /** Drawn as an arc through the air: the way there when we don't know the road, or the way back over the way out. */
  arc: boolean;
}

export interface AtlasTour {
  line: Spot[];
  /** One per day, or just one. */
  stretches: Stretch[];
  /** What the trip is about: the place furthest from where it set off. Its name stands here. */
  focus: Spot;
  /** Its name goes on the left of it, out to sea. */
  left: boolean;
}

const info = land as unknown as LandInfo;
/** Kilometres between points of a line. */
const STEP = 6;
/** Nothing nearer the edge of the land than this, as a share of it: the picture fades out there. */
const EDGE = 0.08;

const { data: pixels } = await sharp(join(process.cwd(), 'src/assets/tours/land.webp')).extractChannel(0).raw().toBuffer({ resolveWithObject: true });
const height = (x: number, y: number) => {
  // the scene smooths the land as it draws it, so smooth it the same way here
  let sum = 0;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const col = Math.min(info.width - 1, Math.max(0, Math.floor(x * info.width) + i));
      const row = Math.min(info.height - 1, Math.max(0, Math.floor(y * info.height) + j));
      sum += pixels[row * info.width + col];
    }
  }
  return decodeHeight(sum / 9, info.top);
};

const round = (n: number, places = 4) => Number(n.toFixed(places));
export function spot(at: LngLat): Spot {
  const [x, y] = onLand(info, at);
  return [round(x), round(y), Math.round(height(x, y))];
}

/** Evenly spaced points along a path, so the light runs at one speed. */
function pace(path: LngLat[]): LngLat[] {
  const cum = measure(path);
  const total = cum[cum.length - 1];
  const count = Math.max(2, Math.round(total / STEP));
  return Array.from({ length: count + 1 }, (_, i) => along(path, cum, (total * i) / count).at);
}

export function atlasTour(tour: Tour): AtlasTour {
  const legs = isTold(tour)
    ? tour.days.map((day, i) => ({ path: dayPath(tour, day), accent: day.accent, arc: i > 0 && i === tour.days.length - 1 }))
    : [tour.from, ...tour.to].slice(1).map((to, i) => ({ path: [[tour.from, ...tour.to][i].at, to.at], accent: tour.accent, arc: true }));
  const line: Spot[] = [];
  const stretches = legs.map(({ path, accent, arc }) => {
    const from = line.length;
    line.push(...pace(path).map(spot));
    return { accent, from, to: line.length - 1, arc };
  });
  if (line.some(([x, y]) => Math.min(x, y, 1 - x, 1 - y) < EDGE)) {
    throw new Error(`"${tour.title}" goes off the land drawn at /tours/. Run "npm run tours:land" and commit src/assets/tours/.`);
  }

  const start = legs[0].path[0];
  const places: Pick<Place, 'at' | 'label'>[] = isTold(tour) ? Object.values(tour.places) : tour.to;
  const focus = places.reduce((far, p) => (haversine(start, p.at) > haversine(start, far.at) ? p : far));
  return { line, stretches, focus: spot(focus.at), left: focus.label === 'left' };
}

/** The towns named on the map while the camera is over a trip. */
export function atlasTowns(tour: Tour): { name: string; at: Spot; left: boolean }[] {
  if (!isTold(tour)) return [tour.from, ...tour.to].map((p) => ({ name: p.name, at: spot(p.at), left: false }));
  return Object.values(tour.places)
    .filter((p, i, all) => p.town && all.findIndex((o) => o.town === p.town) === i)
    .map((p) => ({ name: p.town!, at: spot(p.at), left: p.label === 'left' }));
}

export const landInfo = info;
