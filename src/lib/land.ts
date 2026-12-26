/**
 * The piece of country under the trips at /tours/: which part of the world it covers, and how its
 * picture encodes height. Shared by `npm run tours:land`, which makes it, and the page that draws it.
 */
import type { Bounds, LngLat } from './geo.ts';

export interface LandInfo {
  /** South-west and north-east corners. */
  box: Bounds;
  /** Metres above the sea of the brightest pixel. */
  top: number;
  /** Pixels. */
  width: number;
  height: number;
}

/** The part of a trip's chapter at /tours/ in which its line is drawn: the camera and the words both keep to it. */
export const DRAWN = [0.12, 0.8] as const;

const rad = Math.PI / 180;
/** Web Mercator, in degrees of longitude, growing northwards: shapes keep their proportions at any latitude. */
export const mercator = ([lng, lat]: LngLat): [number, number] => [lng, Math.log(Math.tan(Math.PI / 4 + (lat * rad) / 2)) / rad];

/** Where a place is on the land's picture: 0 to 1 from the left, and from the top. */
export function onLand({ box }: Pick<LandInfo, 'box'>, at: LngLat): [number, number] {
  const [w, s] = mercator(box[0]);
  const [e, n] = mercator(box[1]);
  const [x, y] = mercator(at);
  return [(x - w) / (e - w), (n - y) / (n - s)];
}

/** Heights are stored as square roots, so the low country, most of it, gets most of the 254 steps. 0 is the sea. */
export const encodeHeight = (metres: number, top: number) => (metres <= 0 ? 0 : 1 + Math.round(254 * Math.sqrt(Math.min(1, metres / top))));
export const decodeHeight = (value: number, top: number) => (value <= 0 ? 0 : top * ((value - 1) / 254) ** 2);
