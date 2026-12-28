/**
 * PJ's car, a 2016 Volkswagen Polo GT TDI in Flash Red, with PJ at the wheel. All of it is made here, no model
 * file: the body is a skin stretched over a few measured curves, with its shut lines painted on. The
 * grille, the lamps and the bumper's openings are holes in it with something behind them.
 *
 * Everything is in metres. x runs from the tail (−1.985) to the nose (+2.01), y is up from the road, and z is
 * the car's right, which is the driver's side in India.
 */
import {
  BackSide,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CapsuleGeometry,
  CatmullRomCurve3,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  NoColorSpace,
  Path,
  PlaneGeometry,
  Quaternion,
  Raycaster,
  RepeatWrapping,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  type Material,
  type Texture,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { once } from './sets';

/** How the driver looks: see `driver` in site.config.ts. */
export interface Driver {
  hair: string;
  skin: string;
  shirt: string;
  /** The line round the shirt's collar, or null for none. */
  trim: string | null;
  /** The sunglasses' colour, or null for none. */
  glasses: string | null;
  beard: boolean;
  /** What the number plates say. */
  plate: string;
}

export interface Polo {
  group: Group;
  /** All in radians: the front wheels' lock (+ is to the right), how far the wheels have rolled, the lean, and how far the driver looks round (+ is to the left). */
  pose(steer: number, roll: number, lean: number, pitch: number, glance: number): void;
  /** Where the rear wheels touch the ground, and the lamps, in metres. */
  rear: Vector3[];
  lamps: Vector3[];
  fogs: Vector3[];
  /** And the brake lights. */
  tails: Vector3[];
  /** Changes what the paint and the glass reflect. */
  mirror(env: Texture, strength: number): void;
}

/** Flash Red. Volkswagen publishes no screen colour for it, so this one is set until the film's red measures the same as a photo of the real paint. */
const FLASH_RED = '#e21217';

const AXLE = { front: 1.168, rear: -1.301, y: 0.302, track: 0.712, arch: 0.342 };

type Curve = [number, number][];
/** Reads a measured curve: straight between the points, or eased through them when `round`. */
function read(curve: Curve, at: number): number {
  if (at <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i++) {
    const [x1, y1] = curve[i];
    if (at > x1) continue;
    const [x0, y0] = curve[i - 1];
    const slope = (a: number, b: number) => (curve[b][1] - curve[a][1]) / (curve[b][0] - curve[a][0]);
    const m0 = i > 1 ? slope(i - 2, i) : slope(0, 1);
    const m1 = i < curve.length - 1 ? slope(i - 1, i + 1) : slope(i - 1, i);
    const w = x1 - x0;
    const s = (at - x0) / w;
    const s2 = s * s;
    const s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * y0 + (s3 - 2 * s2 + s) * w * m0 + (3 * s2 - 2 * s3) * y1 + (s3 - s2) * w * m1;
  }
  return curve[curve.length - 1][1];
}
/** The same without the easing, for curves with uneven points. */
function straight(curve: Curve, at: number): number {
  const i = curve.findIndex(([x]) => x >= at);
  if (i < 1) return curve[i < 0 ? curve.length - 1 : 0][1];
  const [[x0, y0], [x1, y1]] = [curve[i - 1], curve[i]];
  return y0 + ((y1 - y0) * (at - x0)) / (x1 - x0 || 1);
}
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const ease = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/* ---------- the shape ---------- */

/** Where a curve that only rises or only falls reaches a value. */
function solve(curve: Curve, value: number): number {
  let [from, to] = [curve[0][0], curve[curve.length - 1][0]];
  const rises = curve[curve.length - 1][1] > curve[0][1];
  for (let i = 0; i < 24; i++) {
    const middle = (from + to) / 2;
    if (read(curve, middle) < value === rises) from = middle;
    else to = middle;
  }
  return (from + to) / 2;
}

/**
 * One half of the body as seen from above, at some height: a line along the door, and a corner at each end,
 * either rounded (a superellipse) or drawn. `nose`, `tail` and `half` say how far it reaches at that height.
 */
interface Hull {
  nose: Curve;
  tail: Curve;
  half: Curve;
  /** Where the corners start, and how square each one is. */
  from: { nose: number; tail: number };
  square: { nose: number; tail: number };
  /** The front corner drawn point by point, as shares of the way forward and out. In place of `square.nose`. */
  corner?: { ahead: Curve; out: Curve };
}

/** From the bumpers and sills up to the bonnet and the windows' lower edge. */
const TUB: Hull = {
  // the splitter, the lip under the mouth, the upper bumper standing out over both, the ledge under the lamps, the grille
  nose: [[0.15, 1.95], [0.163, 2.0], [0.192, 2.008], [0.206, 1.988], [0.222, 1.996], [0.4, 1.98], [0.412, 1.982], [0.424, 2.004], [0.5, 2.01], [0.56, 2.006], [0.577, 1.998], [0.612, 1.968], [0.632, 1.96], [0.7, 1.942], [0.735, 1.912], [0.79, 1.855], [0.86, 1.76]],
  tail: [[0.15, -1.87], [0.26, -1.955], [0.42, -1.985], [0.62, -1.965], [0.7, -1.93], [0.86, -1.9], [1.0, -1.85], [1.1, -1.79]],
  half: [[0.15, 0.775], [0.24, 0.812], [0.45, 0.832], [0.6, 0.841], [0.78, 0.834], [0.92, 0.81], [1.08, 0.765]],
  from: { nose: 0.5, tail: -0.6 },
  square: { nose: 3.3, tail: 4 },
  // flat across the grille, a corner beside it, straight back past the lamp, and another corner ahead of the wheel
  corner: {
    ahead: [[0, 1], [0.1, 0.999], [0.165, 0.994], [0.193, 0.982], [0.228, 0.96], [0.299, 0.9], [0.387, 0.811], [0.46, 0.727], [0.49, 0.69], [0.535, 0.632], [0.686, 0.428], [1, 0]],
    out: [[0, 0], [0.1, 0.247], [0.165, 0.408], [0.193, 0.472], [0.228, 0.553], [0.299, 0.689], [0.387, 0.829], [0.46, 0.94], [0.49, 0.966], [0.535, 0.982], [0.686, 0.995], [1, 1]],
  },
};
/** The windows and pillars, up to the roof. */
const CABIN: Hull = {
  nose: [[0.86, 1.13], [0.95, 1.01], [1.1, 0.79], [1.25, 0.55], [1.35, 0.36], [1.42, 0.2]],
  tail: [[0.86, -1.88], [1.05, -1.8], [1.2, -1.72], [1.33, -1.63], [1.42, -1.55]],
  half: [[0.86, 0.8], [0.95, 0.785], [1.08, 0.752], [1.22, 0.684], [1.34, 0.612], [1.42, 0.565]],
  from: { nose: -0.2, tail: -0.5 },
  square: { nose: 4.6, tail: 4.6 },
};
const BONNET: Curve = [[0.6, 0.97], [0.9, 0.985], [1.02, 0.988], [1.15, 0.985], [1.28, 0.963], [1.41, 0.933], [1.55, 0.898], [1.68, 0.856], [1.78, 0.814], [1.85, 0.776], [1.9, 0.738]];
/** How far out the bonnet's crease is: the two of them run in from the windscreen's corners to the ends of the grille. */
const FOLD: Curve = [[0.6, 0.72], [0.97, 0.65], [1.87, 0.436], [2, 0.42]];
/** And its shut line, outside that: straight ahead from the windscreen to the top of the lamp. */
const SHUT: Curve = [[0.9, 0.66], [1.0, 0.68], [1.3, 0.684], [1.55, 0.682], [1.66, 0.655]];
/** Down the middle of the roof: nearly flat over the seats, bending down only at the windscreen. */
const ROOF: Curve = [[-1.6, 1.4], [-1.3, 1.437], [-0.9, 1.46], [-0.5, 1.469], [-0.15, 1.463], [0.1, 1.441], [0.3, 1.398]];
/** And across it: almost level, a little lower at the rails. */
const roof = (x: number, z: number) => read(ROOF, x) - 0.028 * (Math.abs(z) / 0.53) ** 2.2;
/** The body's upper edge: the bonnet's side, then the foot of the windows. */
const EDGE: Curve = [[-1.8, 1.088], [-1.1, 1.066], [-0.3, 1.006], [0.5, 0.968], [0.85, 0.947], [1.2, 0.888], [1.4, 0.838], [1.5, 0.814], [1.6, 0.794], [1.73, 0.774], [1.83, 0.755], [1.9, 0.736], [1.96, 0.735]];
/** The line pressed into the flanks, from the headlamps to the tail lamps. */
const CREASE: Curve = [[-1.7, 0.945], [-1, 0.94], [0, 0.915], [0.8, 0.88], [1.2, 0.83], [1.5, 0.765], [1.86, 0.65]];

/** A point on a hull. `t` runs 0 at the nose's centre, 1 to 2 along the doors, 3 at the tail's centre. */
function outline(hull: Hull, t: number, y: number, inset = 0): [number, number] {
  const half = read(hull.half, y) - inset;
  const { nose, tail } = hull.from;
  if (t < 1 && hull.corner) return [nose + (read(hull.nose, y) - inset - nose) * read(hull.corner.ahead, t), half * Math.min(1, read(hull.corner.out, t))];
  if (t < 1) {
    const a = t * (Math.PI / 2);
    const e = 2 / hull.square.nose;
    return [nose + (read(hull.nose, y) - inset - nose) * Math.cos(a) ** e, half * Math.sin(a) ** e];
  }
  if (t <= 2) return [nose + (tail - nose) * (t - 1), half];
  const a = (3 - t) * (Math.PI / 2);
  const e = 2 / hull.square.tail;
  return [tail + (read(hull.tail, y) + inset - tail) * Math.cos(a) ** e, half * Math.sin(a) ** e];
}

/** `t` for evenly spaced columns: the corners would otherwise get too few and the flat parts too many. */
function columns(hull: Hull, y: number, count: number): number[] {
  const fine = 3000;
  const length = [0];
  let [px, pz] = outline(hull, 0, y);
  for (let i = 1; i <= fine; i++) {
    const [x, z] = outline(hull, (i / fine) * 3, y);
    const dense = hull.corner && (i / fine) * 3 < 0.55 ? 1.8 : 1; // the front has the most going on
    length.push(length[i - 1] + Math.hypot(x - px, z - pz) * dense);
    [px, pz] = [x, z];
  }
  const out: number[] = [];
  let at = 0;
  for (let c = 0; c <= count; c++) {
    const goal = (c / count) * length[fine];
    while (at < fine && length[at + 1] < goal) at++;
    const part = c === count ? 1 : (goal - length[at]) / (length[at + 1] - length[at] || 1);
    out.push(c === count ? 3 : ((at + part) / fine) * 3);
  }
  return out;
}

/** `t` for a place on the nose, so far out from the middle. */
const ahead = (z: number, y: number) => solve(TUB.corner!.out, clamp(Math.abs(z) / read(TUB.half, y)));

/** The sheet the body is painted on: the hull's side unrolled, the tub above and the cabin below. Both halves share it. */
const SHEET = { tub: { at: 0, y0: 0.13, y1: 1.2, middle: 0.5 }, cabin: { at: 0.5, y0: 0.84, y1: 1.54, middle: 1.1 } };
const COUNT = 200;
/** Rows from the body's upper edge to the middle of the bonnet or the roof. */
const LID = 16;
const COLUMNS = { tub: columns(TUB, SHEET.tub.middle, COUNT), cabin: columns(CABIN, SHEET.cabin.middle, COUNT) };

const across = (part: 'tub' | 'cabin', t: number) => {
  const list = COLUMNS[part];
  let i = 1;
  while (i < COUNT && list[i] < t) i++;
  return (i - 1 + (t - list[i - 1]) / (list[i] - list[i - 1])) / COUNT;
};
const down = (part: 'tub' | 'cabin', y: number) => {
  const { at, y0, y1 } = SHEET[part];
  return at + 0.5 * (1 - (y - y0) / (y1 - y0));
};

type Spot = [number, number];
/** Where something seen from the side (x, y), the front or the back (z, y) lands on the sheet, 0 to 1 each way. */
const spotter = (part: 'tub' | 'cabin') => {
  const hull = part === 'tub' ? TUB : CABIN;
  const turn = (share: number, square: number) => Math.asin(clamp(share) ** (square / 2)) / (Math.PI / 2);
  const lie = (share: number, square: number) => Math.acos(clamp(share) ** (square / 2)) / (Math.PI / 2);
  const { nose, tail } = hull.from;
  const { corner } = hull;
  return {
    side(x: number, y: number): Spot {
      let t = 1 + (x - nose) / (tail - nose);
      if (x > nose) {
        const share = (x - nose) / (read(hull.nose, y) - nose);
        t = corner ? solve(corner.ahead, clamp(share)) : lie(share, hull.square.nose);
      }
      if (x < tail) t = 3 - lie((x - tail) / (read(hull.tail, y) - tail), hull.square.tail);
      return [across(part, t), down(part, y)];
    },
    front: (z: number, y: number): Spot => [across(part, corner ? ahead(z, y) : turn(z / read(hull.half, y), hull.square.nose)), down(part, y)],
    back: (z: number, y: number): Spot => [across(part, 3 - turn(z / read(hull.half, y), hull.square.tail)), down(part, y)],
  };
};
const TUB_AT = spotter('tub');
const CABIN_AT = spotter('cabin');

/**
 * An edge of the windscreen's pillar, from one place seen from the side (x, y) up to another. The body is round there,
 * so a line drawn on the sheet would come out bent. This is where a flat cut through both ends meets the skin, made
 * the way you look at a car from its front corner.
 */
function pillar(foot: [number, number], head: [number, number], steps = 24): Spot[] {
  const skinAt = (t: number, y: number) => {
    const [x, z] = outline(CABIN, t, y);
    return new Vector3(x, y, z);
  };
  /** Halves its way to where `past` turns true, between the middle of the windscreen and the doors. */
  const seek = (past: (t: number) => boolean) => {
    let [from, to] = [0, 1];
    for (let i = 0; i < 30; i++) {
      const middle = (from + to) / 2;
      if (past(middle)) to = middle;
      else from = middle;
    }
    return (from + to) / 2;
  };
  const [a, b] = [foot, head].map(([x, y]) => skinAt(seek((t) => outline(CABIN, t, y)[0] < x), y));
  const normal = new Vector3().crossVectors(b.clone().sub(a), new Vector3(0.8, 0, 0.6));
  const side = Math.sign(normal.dot(skinAt(1, a.y).sub(a)));
  return Array.from({ length: steps + 1 }, (_, i): Spot => {
    const y = a.y + ((b.y - a.y) * i) / steps;
    return [across('cabin', seek((t) => normal.dot(skinAt(t, y).sub(a)) * side > 0)), down('cabin', y)];
  });
}

/**
 * The rear bumper, the one of the 2014 Polo GTI ("Type 3"). Places on it are seen from behind: (z, y), one half.
 * Measured from photos of one on a white Polo, laid back onto this body, and from photos of the bumper by itself.
 */
const BUMPER = {
  /** It ends here, and the tailgate starts there. */
  y0: 0.262,
  y1: 0.7365,
  /** The pressed-in panel round the number plate: how far out its edge is, at each height. */
  wing: [[0.47, 0.515], [0.5, 0.492], [0.55, 0.452], [0.59, 0.415], [0.615, 0.375], [0.632, 0.32]] as Curve,
  /** The diffuser's gloss black frame, and the opening in it. */
  frame: [[0, 0.437], [0.49, 0.437], [0.515, 0.433], [0.535, 0.42], [0.585, 0.335], [0.605, 0.308], [0.64, 0.292], [0.7, 0.287]] as [number, number][],
  hole: { from: -0.008, depth: 0.06, edge: [[0, 0.4], [0.465, 0.4], [0.485, 0.396], [0.502, 0.384], [0.552, 0.3], [0.566, 0.255], [0, 0.255]] as [number, number][] },
  /** The slanting edges, first of the frame and then of the panel, going up. The skin's columns follow them, or they would come out jagged. */
  slant: [[0.262, 0.65], [0.3, 0.612], [0.335, 0.585], [0.42, 0.535], [0.45, 0.518], [0.47, 0.515], [0.5, 0.492], [0.55, 0.452], [0.59, 0.415], [0.615, 0.375], [0.632, 0.32], [0.7365, 0.32]] as Curve,
  /** Where the fins are. */
  fins: [0.095, 0.285],
};
/** A place on the back, so far in from the skin. */
function rearward(z: number, y: number, deep = 0): [number, number, number] {
  const share = clamp(z / read(TUB.half, y)) ** (TUB.square.tail / 2);
  const [x, out] = outline(TUB, 3 - Math.asin(share) / (Math.PI / 2), y, deep);
  return [x, y, out];
}
/** How far the bumper stands out from the plain hull there. */
function pressing(z: number, y: number): number {
  const round = ease(0.8, 0.62, z);
  // the ledge under the tailgate, with a sharp edge that catches the light
  let out = 0.021 * ease(0.56, 0.664, y) * ease(0.692, 0.669, y) * (0.35 + 0.65 * round);
  // the panel round the plate stands upright while the bumper leans out over it
  const rim = read(BUMPER.wing, y);
  out -= 0.034 * ease(rim + 0.011, rim - 0.011, z) * ease(0.64, 0.624, y) * clamp((y - 0.468) / 0.15);
  // tucked in under the fold below that, then out again for the diffuser's frame
  out -= 0.014 * ease(0.478, 0.442, y) * round;
  out += 0.02 * ease(0.444, 0.434, y) * ease(0.64, 0.56, z);
  // the reflectors' slots
  const slot = 0.41 - 0.1 * (z - 0.56);
  out -= 0.006 * ease(0.545, 0.556, z) * ease(0.742, 0.728, z) * ease(0.024, 0.016, Math.abs(y - slot));
  // and the lip that runs on to the wheel
  return out + 0.012 * ease(0.3, 0.286, y) * ease(0.56, 0.66, z);
}
/** All of it as one skin, much finer than the rest of the body: the edges in it are only millimetres wide. */
function bumper(): BufferGeometry {
  const rows = [BUMPER.y0];
  for (const [to, steps] of [[0.284, 3], [0.302, 4], [0.38, 5], [0.43, 8], [0.446, 5], [0.48, 7], [0.61, 11], [0.645, 8], [0.662, 3], [0.7, 9], [BUMPER.y1, 3]]) {
    const from = rows[rows.length - 1];
    for (let i = 1; i <= steps; i++) rows.push(from + ((to - from) * i) / steps);
  }
  const [inner, over, outer] = [52, 8, 56];
  const wide = inner + over + outer;
  const start = TUB_AT.side(-1.632, 0.45)[0];
  const sheet = new PlaneGeometry(1, 1, wide, rows.length - 1);
  const [p, uv] = [sheet.attributes.position, sheet.attributes.uv];
  for (let i = 0; i < p.count; i++) {
    const y = rows[rows.length - 1 - Math.floor(i / (wide + 1))];
    const k0 = i % (wide + 1);
    const slant = read(BUMPER.slant, y);
    const [near, far] = [TUB_AT.back(slant - 0.014, y)[0], TUB_AT.back(slant + 0.014, y)[0]];
    const u = k0 <= inner ? 1 + ((near - 1) * k0) / inner : k0 <= inner + over ? near + ((far - near) * (k0 - inner)) / over : far + ((start - far) * (k0 - inner - over)) / outer;
    const c = u * COUNT;
    const k = Math.min(COUNT - 1, Math.floor(c));
    const t = COLUMNS.tub[k] + (COLUMNS.tub[k + 1] - COLUMNS.tub[k]) * (c - k);
    const [ax, z] = outline(TUB, t, y);
    const [x, out] = outline(TUB, t, y, -0.0008 - pressing(z, y) * ease(-1.636, -1.7, ax)); // a hair proud, where it overlaps the rest
    p.setXYZ(i, x, y, u === 1 ? 0 : flanks(x, y, out));
    uv.setXY(i, u, 1 - down('tub', y));
  }
  sheet.computeVertexNormals();
  return sheet;
}

/** Rounds a corner of an outline on the cabin's sheet, from `before` metres ahead of it to `after` metres past it. */
function soften(spots: Spot[], corner: number, before: number, after: number): Spot[] {
  const long = ([u0, v0]: Spot, [u1, v1]: Spot) => Math.hypot((u1 - u0) * 3.66, (v1 - v0) * 1.4); // the sheet's size in metres
  /** The place so far along the outline from the corner, and the next point beyond it. */
  const walk = (step: 1 | -1, reach: number): [Spot, number] => {
    let i = corner;
    for (let left = reach; spots[i + step]; i += step) {
      const [a, b] = [spots[i], spots[i + step]];
      const far = long(a, b);
      if (far > left) return [[a[0] + ((b[0] - a[0]) * left) / far, a[1] + ((b[1] - a[1]) * left) / far], i + step];
      left -= far;
    }
    return [spots[i], i + step];
  };
  const [from, last] = walk(-1, before);
  const [to, next] = walk(1, after);
  const at = spots[corner];
  const arc = Array.from({ length: 17 }, (_, i): Spot => {
    const f = i / 16;
    const mix = (k: 0 | 1) => (1 - f) ** 2 * from[k] + 2 * f * (1 - f) * at[k] + f * f * to[k];
    return [mix(0), mix(1)];
  });
  return [...spots.slice(0, last + 1), ...arc, ...spots.slice(next)];
}

/** How far out the tub's side is, once it is pressed into shape. `z` is what the hull says. */
function flanks(x: number, y: number, z: number): number {
  const flank = ease(1.62, 1.3, x) * ease(-1.75, -1.5, x) * ease(0.6, 0.75, z);
  const pressed = flank * ease(-1.6, -1.42, x); // the line fades out just ahead of the tail lamp
  const under = read(CREASE, x) - y;
  let out = z + 0.011 * pressed * ease(-0.008, 0.008, under) * ease(0.32, 0.02, under);
  // the doors are scooped out low down, and the arches stand a little proud
  out -= 0.02 * ease(-0.95, -0.6, x) * ease(0.82, 0.5, x) * Math.exp(-(((y - 0.46) / 0.075) ** 2));
  for (const axle of [AXLE.front, AXLE.rear]) out += 0.016 * flank * Math.exp(-(((Math.hypot(x - axle, y - AXLE.y) - AXLE.arch) / 0.04) ** 2));
  return out;
}

/** The right half of a hull and the lid on top of it, as one skin. `keep` can leave pieces out. */
function skin(part: 'tub' | 'cabin', keep: (x: number, y: number, z: number, t: number, lid: boolean) => boolean = () => true): BufferGeometry {
  const hull = part === 'tub' ? TUB : CABIN;
  const tub = part === 'tub';
  const list = COLUMNS[part];
  const position: number[] = [];
  const uv: number[] = [];
  const turn: number[] = [];
  const edges: [number, number, number][] = [];
  let rows = 0;
  list.forEach((t, c) => {
    const [ax] = outline(hull, t, tub ? 0.7 : 1.4);
    // where this column starts and ends, with a row on each side of the crease so that it stays sharp
    const round = tub ? 0.045 - 0.033 * ease(1.45, 1.75, ax) : 0.035;
    let top = read(EDGE, ax);
    // the sides lean in as they rise, so where they meet the roof takes a few goes to find
    if (!tub) for (let i = 0; i < 8; i++) top = roof(...outline(hull, t, i ? top : 1.4, round));
    // a row at each fold of the bumper
    const stops: [number, number][] = tub
      ? [[0.15, 0], [0.163, 1], [0.192, 2], [0.206, 1], [0.222, 1], [0.4, 5], [0.412, 1], [0.424, 1], [0.5, 2], [0.56, 2], [0.577, 1], [0.612, 2], [0.632, 1], [read(CREASE, ax) - 0.008, 5], [read(CREASE, ax) + 0.008, 1], [top - round, 4], [top, 5]]
      : [[0.86, 0], [top - round, 14], [top, 7]];
    const heights = [stops[0][0]];
    for (let s = 1; s < stops.length; s++) {
      const [to, steps] = stops[s];
      const from = stops[s - 1][0];
      for (let i = 1; i <= steps; i++) {
        const f = i / steps;
        heights.push(s === stops.length - 1 ? from + (to - from) * Math.sin((f * Math.PI) / 2) : from + (to - from) * f);
      }
    }
    let edge: [number, number, number] = [0, 0, 0];
    for (const y of heights) {
      const k = clamp((y - (top - round)) / round);
      let [x, z] = outline(hull, t, y, round * (1 - Math.sqrt(1 - k * k)));
      if (tub) z = flanks(x, y, z);
      position.push(x, y, z);
      uv.push(c / COUNT, 1 - down(part, y));
      turn.push(t);
      edge = [x, y, z];
    }
    edges.push(edge);
    rows = heights.length + LID;
    // room for the lid, which needs every column's edge first
    for (let k = 0; k < LID; k++) {
      position.push(0, 0, 0);
      uv.push(0, 0);
      turn.push(t);
    }
  });

  // the lid: from the edge in to the middle, following the bonnet's or the roof's own curve
  const wing = edges.filter(([x, , z]) => tub && x > 0.5 && z > 0.45).sort((a, b) => a[0] - b[0]);
  const [reach, rim]: Curve[] = [wing.map(([x, , z]) => [x, z]), wing.map(([x, y]) => [x, y])];
  /** The bonnet: almost flat between its creases, falling away to the wings outside them. */
  const bonnet = (x: number, z: number) => {
    const fold = read(FOLD, x);
    const bow = 0.036 * ease(1.25, 1.85, x) * Math.min(1.35, z / 0.43) ** 2; // its front edge curves back towards the lamps
    const crown = read(BONNET, x + bow) - 0.014 * ease(1.9, 1.5, x) * Math.min(1, z / fold) ** 2;
    if (z <= fold) return crown;
    const s = clamp((z - fold) / Math.max(0.14, straight(reach, x) - fold));
    return crown + (straight(rim, x) - crown) * (0.5 * s + 0.5 * s * s);
  };
  list.forEach((t, c) => {
    const [ex, ey, ez] = edges[c];
    const front = tub && t < 1.5;
    const spine = tub ? (front ? 1.72 - 0.97 * ease(0.1, 1, t) : -1.2) : clamp(ex, -1.15, -0.15);
    const along = (f: number) => [ex + (spine - ex) * f, ez * (1 - f)];
    // where this column crosses the crease, which gets a row on each side
    let cross = 0.12;
    if (front && ez > read(FOLD, ex)) {
      let far = 1;
      cross = 0;
      for (let i = 0; i < 20; i++) {
        const middle = (cross + far) / 2;
        const [x, z] = along(middle);
        if (z > read(FOLD, x)) cross = middle;
        else far = middle;
      }
      cross = Math.max(0.12, cross);
    }
    const lift = front ? bonnet(ex, ez) - ey : 0;
    for (let k = 1; k <= LID; k++) {
      const f = !front ? k / LID : k <= 6 ? (cross - 0.012) * (k / 6) : cross + 0.012 + (1 - cross - 0.012) * ((k - 7) / (LID - 7));
      const [x, z] = along(f);
      const y = front ? bonnet(x, z) - lift * (1 - f) ** 4 : tub ? ey : roof(x, z);
      const at = c * rows + rows - LID + k - 1;
      [position[at * 3], position[at * 3 + 1], position[at * 3 + 2]] = [x, y, z];
      [uv[at * 2], uv[at * 2 + 1]] = [c / COUNT, 1 - down(part, (front ? Math.max(ey, 0.8) : ey) + 0.055 * f)];
    }
  });

  const index: number[] = [];
  const middle = (corners: number[], axis: number) => corners.reduce((sum, i) => sum + position[i * 3 + axis], 0) / corners.length;
  for (let c = 0; c < COUNT; c++) {
    for (let r = 0; r < rows - 1; r++) {
      const a = c * rows + r;
      const b = a + rows;
      const corners = [a, b, a + 1, b + 1];
      if (!keep(middle(corners, 0), middle(corners, 1), middle(corners, 2), turn[a], r >= rows - LID - 1)) continue;
      index.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  // the halves meet in the middle without a ridge
  const normal = geometry.attributes.normal;
  const n = new Vector3();
  for (let i = 0; i < normal.count; i++) {
    if (Math.abs(position[i * 3 + 2]) > 1e-3) continue;
    n.fromBufferAttribute(normal, i).setZ(0).normalize();
    normal.setXYZ(i, n.x, n.y, n.z);
  }
  return geometry;
}

/** The same thing on the car's left. */
function mirror(geometry: BufferGeometry): BufferGeometry {
  const other = geometry.clone().scale(1, 1, -1);
  const index = other.index!; // the triangles face the wrong way now

  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i);
    index.setX(i, index.getX(i + 1));
    index.setX(i + 1, a);
  }
  return other;
}
const both = (geometry: BufferGeometry) => mergeGeometries([geometry, mirror(geometry)]);

/* ---------- the paintwork ---------- */

/** Clear coat, roughness and metal, each 0 to 1. */
type Finish = [number, number, number];
const PAINT: Finish = [1, 0.42, 0];
const GLOSS: Finish = [1, 0.3, 0];
const PLASTIC: Finish = [0, 0.75, 0];
const CHROME: Finish = [0.4, 0.14, 1];

/** Paints three sheets at once: colour (which can have holes), finish, and what glows. `metre` is how many pixels one is. */
function easel(W: number, H: number, metre: number) {
  const make = () => {
    const el = document.createElement('canvas');
    el.width = W;
    el.height = H;
    const ctx = el.getContext('2d')!;
    ctx.lineJoin = ctx.lineCap = 'round';
    return { el, ctx };
  };
  const colour = make();
  const finish = make();
  const glow = make();

  const trace = (ctx: CanvasRenderingContext2D, spots: Spot[], closed: boolean) => {
    ctx.beginPath();
    spots.forEach(([u, v], i) => (i ? ctx.lineTo(u * W, v * H) : ctx.moveTo(u * W, v * H)));
    if (closed) ctx.closePath();
  };
  const tone = ([coat, rough, metal]: Finish) => `rgb(${Math.round(coat * 255)},${Math.round(rough * 255)},${Math.round(metal * 255)})`;
  const fill = (spots: Spot[], color: string | CanvasGradient, how: Finish, soft = 0) => {
    for (const [ctx, style] of [[colour.ctx, color], [finish.ctx, tone(how)]] as const) {
      trace(ctx, spots, true);
      ctx.fillStyle = style;
      ctx.fill();
      if (!soft) continue;
      ctx.strokeStyle = style;
      ctx.lineWidth = soft * metre * 2;
      ctx.stroke();
    }
  };
  const line = (spots: Spot[], color: string, how: Finish, width: number) => {
    for (const [ctx, style] of [[colour.ctx, color], [finish.ctx, tone(how)]] as const) {
      trace(ctx, spots, false);
      ctx.strokeStyle = style;
      ctx.lineWidth = Math.max(1.2, width * metre);
      ctx.stroke();
    }
  };
  const cut = (spots: Spot[], soft = 0) => {
    const { ctx } = colour;
    ctx.globalCompositeOperation = 'destination-out';
    trace(ctx, spots, true);
    ctx.fill();
    if (soft) {
      ctx.lineWidth = soft * metre * 2;
      ctx.stroke();
    }
    ctx.globalCompositeOperation = 'source-over';
  };
  const light = (spots: Spot[], color: string, blur = 0) => {
    const { ctx } = glow;
    ctx.save();
    ctx.shadowColor = color;
    ctx.shadowBlur = blur * metre;
    trace(ctx, spots, true);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  };
  /** Honeycomb, wider than it is tall, over an area of the nose: `from` and `to` are its corners. */
  const comb = (area: Spot[], at: (z: number, y: number) => Spot, from: [number, number], to: [number, number], wide: number) => {
    const tall = wide * 0.56;
    // cells on the middle line run on into the other half
    const half = (z: number, y: number): Spot => {
      const [u, v] = at(Math.abs(z), y);
      return [z < 0 ? -u : u, v];
    };
    fill(area, '#020203', PLASTIC);
    for (const { ctx } of [colour, finish]) {
      ctx.save();
      trace(ctx, area, true);
      ctx.clip();
    }
    for (let row = 0, y = from[1]; y < to[1] + tall; y += tall / 2, row++) {
      for (let z = from[0] + (row % 2 ? wide * 0.75 : 0); z < to[0] + wide; z += wide * 1.5) {
        const cell = (dy: number) => [[-0.5, 0], [-0.25, 0.5], [0.25, 0.5], [0.5, 0], [0.25, -0.5], [-0.25, -0.5], [-0.5, 0]].map(([a, b]) => half(z + a * wide, y + b * tall + dy));
        line(cell(0), '#1d1e21', GLOSS, 0.0052);
        line(cell(0.0012).slice(0, 4), '#4b4e54', GLOSS, 0.0014); // light along the upper edges
      }
    }
    for (const { ctx } of [colour, finish]) ctx.restore();
    line(at(0, 1)[0] === area[0][0] ? area : [...area, area[0]], '#0a0a0b', GLOSS, 0.007); // left open at the car's middle line
  };
  /** A round thing on the nose or the tail, which the sheet stretches: traced, not drawn as an arc. */
  const disc = (at: (z: number, y: number) => Spot, z: number, y: number, r: number, across = r): Spot[] =>
    Array.from({ length: 28 }, (_, i) => at(z + Math.cos((i / 14) * Math.PI) * across, y + Math.sin((i / 14) * Math.PI) * r));

  const wash = (color: string, how: Finish) => {
    for (const ctx of [colour.ctx, finish.ctx, glow.ctx]) {
      ctx.fillStyle = ctx === colour.ctx ? color : ctx === finish.ctx ? tone(how) : '#000';
      ctx.fillRect(0, 0, W, H);
    }
  };
  const done = () => {
    const texture = ({ el }: { el: HTMLCanvasElement }, space: typeof SRGBColorSpace | typeof NoColorSpace) => {
      const t = once(new CanvasTexture(el));
      t.colorSpace = space;
      t.anisotropy = 8;
      return t;
    };
    return { map: texture(colour, SRGBColorSpace), finish: texture(finish, NoColorSpace), glow: texture(glow, SRGBColorSpace) };
  };
  return { colour, finish, glow, trace, fill, line, cut, light, comb, disc, wash, done };
}

/** A corner-by-corner outline with its corners rounded off, for the openings in the nose. */
function rounded(points: Spot[], r: number): Spot[] {
  return points.flatMap((p, i): Spot[] => {
    const toward = (other: Spot): Spot => {
      const far = Math.hypot(other[0] - p[0], other[1] - p[1]);
      const f = Math.min(r, far * 0.45) / far;
      return [p[0] + (other[0] - p[0]) * f, p[1] + (other[1] - p[1]) * f];
    };
    if (p[0] === 0) return [p]; // the middle of the car, where the other half carries on
    const [a, b] = [toward(points[(i + points.length - 1) % points.length]), toward(points[(i + 1) % points.length])];
    return [0, 0.25, 0.5, 0.75, 1].map((f): Spot => [0, 1].map((k) => a[k] * (1 - f) ** 2 + 2 * p[k] * f * (1 - f) + b[k] * f * f) as Spot);
  });
}
/**
 * The openings in the nose, as seen from the front: (z, y), the right half. Measured from drawings of the car and
 * from photos of the 2014 Polo GTI's front, which is the "Type 3" one PJ's has.
 */
const OPENINGS = {
  grille: { depth: 0.014, edge: rounded([[0, 0.729], [0.2, 0.7285], [0.43, 0.725], [0.392, 0.645], [0.384, 0.633], [0, 0.631]], 0.006) },
  lamp: { depth: 0.02, edge: rounded([[0.446, 0.725], [0.54, 0.744], [0.63, 0.762], [0.7, 0.774], [0.765, 0.781], [0.791, 0.768], [0.789, 0.735], [0.77, 0.65], [0.745, 0.626], [0.635, 0.611], [0.49, 0.598], [0.405, 0.643]], 0.012) },
  mouth: { depth: 0.035, edge: rounded([[0, 0.396], [0.362, 0.394], [0.385, 0.384], [0.53, 0.264], [0.505, 0.25], [0.38, 0.244], [0, 0.241]], 0.012) },
  vent: { depth: 0.03, edge: rounded([[0.375, 0.41], [0.47, 0.422], [0.62, 0.436], [0.715, 0.442], [0.745, 0.43], [0.76, 0.395], [0.757, 0.33], [0.738, 0.275], [0.71, 0.254], [0.592, 0.252], [0.465, 0.378], [0.43, 0.4]], 0.01) },
} satisfies Record<string, { depth: number; edge: Spot[] }>;

/** The fog lamp's black plate, over the honeycomb in each vent, and the two lamps in it: the fog lamp, and outside it the one for corners. */
const FOG = {
  plate: { depth: 0.012, edge: rounded([[0.5, 0.392], [0.535, 0.42], [0.62, 0.4295], [0.712, 0.4355], [0.738, 0.425], [0.75, 0.395], [0.748, 0.348], [0.522, 0.344]], 0.006) },
  lamp: rounded([[0.529, 0.359], [0.546, 0.408], [0.558, 0.4135], [0.656, 0.4225], [0.642, 0.36]], 0.007),
  corner: rounded([[0.66, 0.361], [0.68, 0.4235], [0.708, 0.4255], [0.725, 0.417], [0.733, 0.39], [0.73, 0.362]], 0.007),
  bulb: [0.597, 0.39],
} satisfies { plate: { depth: number; edge: Spot[] }; lamp: Spot[]; corner: Spot[]; bulb: Spot };

/** What is in those openings, on a flat sheet of its own: 0.82 m across from the car's middle, and from 0.15 to 0.8 m up. */
const FACE = { wide: 0.82, y0: 0.15, y1: 0.8 };
const faceAt = (z: number, y: number): Spot => [z / FACE.wide, 1 - (y - FACE.y0) / (FACE.y1 - FACE.y0)];
function facework(size: number) {
  const W = size / 2;
  const sheet = { W, H: Math.round((W * (FACE.y1 - FACE.y0)) / FACE.wide) };
  const { colour, finish, trace, fill, line, light, comb, disc, glow, wash, done } = easel(sheet.W, sheet.H, W / FACE.wide);
  const metre = W / FACE.wide;
  const at = faceAt;
  const spots = (points: Spot[]) => points.map(([z, y]) => at(z, y));
  wash('#050506', PLASTIC);
  /* the grille's honeycomb, and under it a red line, a chrome one, and black */
  comb(spots([[0, 0.75], [0.46, 0.75], [0.46, 0.62], [0, 0.62]]), at, [0, 0.636], [0.44, 0.734], 0.052);
  line(spots([[0, 0.6365], [0.3, 0.638], [0.42, 0.642]]), '#060607', GLOSS, 0.014);
  line(spots([[0, 0.6525], [0.3, 0.6535], [0.42, 0.6575]]), '#c3101a', GLOSS, 0.0055);
  line(spots([[0, 0.6465], [0.3, 0.6475], [0.42, 0.6515]]), '#f1f3f5', CHROME, 0.0055);

  /* the bumper: honeycomb across the mouth and low in each vent, with the fog lamp's plate over it */
  comb(spots([[0, 0.42], [0.6, 0.42], [0.6, 0.22], [0, 0.22]]), at, [0, 0.236], [0.56, 0.4], 0.058);
  comb(spots([[0.5, 0.345], [0.8, 0.345], [0.8, 0.23], [0.5, 0.23]]), at, [0.52, 0.25], [0.77, 0.345], 0.04);
  fill(spots(FOG.plate.edge), '#0b0b0d', GLOSS, 0.004);
  const [bulbZ, bulbY] = FOG.bulb;
  for (const cell of [FOG.lamp, FOG.corner]) {
    const lit = cell === FOG.lamp;
    const edge = spots(cell);
    // the reflector: bright above and below, darker across the middle, pressed into upright flutes
    const shine = colour.ctx.createLinearGradient(0, at(0, 0.424)[1] * sheet.H, 0, at(0, 0.359)[1] * sheet.H);
    for (const [stop, tone] of [[0, '#dfe5ea'], [0.3, '#8d969e'], [0.55, '#59616a'], [0.75, '#a9b1b8'], [1, '#e8edf0']] as const) shine.addColorStop(stop, tone);
    fill(edge, shine, CHROME);
    for (const { ctx } of [colour, finish]) {
      ctx.save();
      trace(ctx, edge, true);
      ctx.clip();
    }
    for (let z = 0.52, i = 0; z < 0.74; z += 0.0085, i++) {
      line(spots([[z, 0.355], [z + 0.012, 0.43]]), i % 2 ? '#3d444b' : '#717a82', CHROME, 0.0022);
      line(spots([[z + 0.0026, 0.355], [z + 0.0146, 0.43]]), '#f6f9fb', CHROME, 0.0013);
    }
    if (lit) {
      fill(disc(at, bulbZ, bulbY, 0.0225), '#cfd6db', CHROME);
      fill(disc(at, bulbZ, bulbY, 0.0165), '#fff6e2', [1, 0.05, 0.2]);
    }
    for (const { ctx } of [colour, finish]) ctx.restore();
    line([...edge, edge[0]], '#030304', GLOSS, 0.0045);
  }
  // only the fog lamp is on: the bulb, and what the reflector makes of it
  {
    const { ctx } = glow;
    const [u, v] = at(bulbZ, bulbY);
    const warm = ctx.createRadialGradient(u * sheet.W, v * sheet.H, 0, u * sheet.W, v * sheet.H, 0.062 * metre);
    for (const [stop, tone] of [[0, 'rgb(255,240,212)'], [0.26, 'rgb(255,232,196)'], [0.36, 'rgb(128,114,92)'], [1, 'rgb(40,35,28)']] as const) warm.addColorStop(stop, tone);
    trace(ctx, spots(FOG.lamp), true);
    ctx.fillStyle = warm;
    ctx.fill();
  }

  /* the headlamps, "Golf style": smoked black, two projectors, and round each a bright tick with a red line in it */
  // `lamp` finds a place in one: 0 at the grille to 1 at the outer corner, and how high it is
  const lamp = (s: number, y: number): Spot => at(0.408 + s * 0.38, 0.6 + (y - 0.619) * 1.16);
  const path = (points: Spot[]) => points.map(([s, y]) => lamp(s, y));
  /** A band as wide as `wide` along a path, for things that also glow. */
  const band = (points: Spot[], wide: number, color: string, how: Finish, shine?: string, blur = 0) => {
    line(path(points), color, how, wide);
    if (!shine) return;
    const { ctx } = glow;
    ctx.save();
    ctx.shadowColor = shine;
    ctx.shadowBlur = blur * metre;
    trace(ctx, path(points), false);
    ctx.strokeStyle = shine;
    ctx.lineWidth = wide * metre;
    ctx.stroke();
    ctx.restore();
  };
  fill(spots([[0.39, 0.8], [FACE.wide, 0.8], [FACE.wide, 0.58], [0.39, 0.58]]), '#08090b', GLOSS);
  // a dotted pattern in the black, under and between the lights
  for (let s = 0.14; s < 0.9; s += 0.019) fill(disc(lamp, s, 0.63 + Math.max(0, s - 0.45) * 0.028, 0.0015, 0.0042), '#5d656d', CHROME);
  for (const [s, y, wide] of [[0.27, 0.69, 0.06], [0.7, 0.71, 0.074]] as const) {
    // the chrome hood over each, the projector, and the lens in it
    band([[s - wide * 1.6, y + 0.012], [s - wide * 0.9, y + 0.022 + wide * 0.08], [s + wide * 1.5, y + 0.026 + wide * 0.08]], 0.007, '#aeb6bd', CHROME);
    fill(disc(lamp, s, y, 0.021 + wide * 0.06, wide), '#30353a', CHROME);
    fill(disc(lamp, s, y, 0.016 + wide * 0.06, wide * 0.78), '#0b0e12', [1, 0.04, 0.6]);
    fill(disc(lamp, s - wide * 0.2, y + 0.006, 0.006, wide * 0.26), '#c5d3de', [1, 0.05, 0]);
  }
  light(disc(lamp, 0.7, 0.71, 0.013, 0.04), 'rgb(214,228,255)', 0.012);
  const ticks: Spot[][] = [[[0.03, 0.648], [0.2, 0.642], [0.36, 0.643], [0.41, 0.656], [0.5, 0.718]], [[0.45, 0.644], [0.62, 0.65], [0.81, 0.658], [0.87, 0.67], [0.945, 0.742]]];
  for (const tick of ticks) {
    band(tick.map(([s, y], i) => [s - (i > 2 ? 0.032 : 0.004), y + (i > 2 ? 0.002 : 0.0105)]), 0.0055, '#d3101a', GLOSS, 'rgb(120,4,8)');
    band(tick, 0.0105, '#f4f8fc', CHROME, 'rgb(226,236,255)', 0.012);
  }
  return done();
}

/**
 * The tail lamps: smoked black ones made after the Audi Q2's. Places in one are in metres along the skin, from beside the
 * badges out and round the corner, and up from the road. All of it is measured from photos of a pair on a white Polo,
 * laid back onto this body from where the camera must have been.
 */
const REAR = (() => {
  const LONG = 0.56;
  const [from, to] = [TUB_AT.back(0.44, 0.9)[0], TUB_AT.side(-1.45, 0.9)[0]];
  const along = (a: number) => from + ((to - from) * a) / LONG;
  return {
    depth: 0.013,
    edge: rounded([[0.053, 0.874], [0.063, 0.918], [0.082, 0.974], [0.104, 1.014], [0.123, 1.03], [0.157, 1.039], [0.207, 1.046], [0.294, 1.05], [0.395, 1.046], [0.429, 1.037], [0.43, 0.956], [0.402, 0.871], [0.378, 0.814], [0.28, 0.809], [0.107, 0.812], [0.055, 0.853]], 0.011),
    /** Where one lands on the body's sheet. */
    on: (a: number, y: number): Spot => [along(a), down('tub', y)],
    /** And in the world, so far in from the skin. */
    place(a: number, y: number, deep: number): [number, number, number] {
      const c = along(a) * COUNT;
      const i = Math.min(COUNT - 1, Math.floor(c));
      const [x, out] = outline(TUB, COLUMNS.tub[i] + (COLUMNS.tub[i + 1] - COLUMNS.tub[i]) * (c - i), y, deep);
      return [x, y, flanks(x, y, out)];
    },
    /** The sheet its inside is painted on: what it covers. */
    sheet: { a0: 0.04, a1: 0.45, y0: 0.795, y1: 1.063 },
  };
})();
const rearAt = (a: number, y: number): Spot => {
  const { a0, a1, y0, y1 } = REAR.sheet;
  return [(a - a0) / (a1 - a0), 1 - (y - y0) / (y1 - y0)];
};
function rearwork(size: number) {
  const { a0, a1, y0, y1 } = REAR.sheet;
  const W = size / 4;
  const H = Math.round((W * (y1 - y0)) / (a1 - a0));
  const metre = W / (a1 - a0);
  const { colour, finish, glow, trace, fill, line, light, disc, wash, done } = easel(W, H, metre);
  const spots = (points: Spot[], round = 0) => (round ? rounded(points, round) : points).map(([a, y]) => rearAt(a, y));
  /** From one place to another, in several tones. */
  const shade = (ctx: CanvasRenderingContext2D, from: Spot, to: Spot, tones: [number, string][]) => {
    const [[u0, v0], [u1, v1]] = [rearAt(...from), rearAt(...to)];
    const g = ctx.createLinearGradient(u0 * W, v0 * H, u1 * W, v1 * H);
    for (const [stop, tone] of tones) g.addColorStop(stop, tone);
    return g;
  };
  /** Draws only inside an outline, on every sheet. */
  const within = (area: Spot[], draw: () => void) => {
    const all = [colour.ctx, finish.ctx, glow.ctx];
    for (const ctx of all) {
      ctx.save();
      trace(ctx, area, true);
      ctx.clip();
    }
    draw();
    for (const ctx of all) ctx.restore();
  };
  const SMOKE: Finish = [1, 0.22, 0.5];
  const CLEAR: Finish = [1, 0.1, 1];
  const DARK = '#040405';
  wash('#070708', GLOSS);

  /* what it is made of, before anything is lit */
  // the frame's own edge, a little way in from the body
  line(spots([[0.066, 0.872], [0.075, 0.915], [0.094, 0.97], [0.114, 1.006], [0.133, 1.02], [0.165, 1.029], [0.21, 1.036], [0.3, 1.04]]), '#34373b', SMOKE, 0.0016);
  // the dome over the lights: smoked, and brighter towards the corner
  const dome = spots([[0.294, 1.003], [0.126, 0.999], [0.143, 1.012], [0.18, 1.022], [0.225, 1.028], [0.265, 1.029], [0.289, 1.019]], 0.006);
  fill(dome, shade(colour.ctx, [0.13, 1], [0.29, 1], [[0, '#1b1c1e'], [0.55, '#26282a'], [0.8, '#4b4e52'], [1, '#2c2e31']]), SMOKE);
  line(spots([[0.294, 1.002], [0.126, 0.998]]), '#777b80', CLEAR, 0.0014);

  // round the corner: a tall grey reflector with a bright edge, and the red one beside it
  const grey = spots([[0.376, 0.99], [0.413, 0.988], [0.414, 0.91], [0.403, 0.873], [0.382, 0.943]], 0.003);
  fill(grey, '#2e2f31', SMOKE);
  within(grey, () => {
    for (let y = 0.87; y < 0.992; y += 0.0036) line(spots([[0.37, y], [0.42, y]]), '#4a4b4d', SMOKE, 0.0011);
  });
  line(spots([[0.374, 0.99], [0.38, 0.943], [0.401, 0.874]]), '#8b9095', CLEAR, 0.0024);
  const red = spots([[0.341, 0.942], [0.364, 0.942], [0.388, 0.89], [0.36, 0.868], [0.338, 0.893]], 0.002);
  fill(red, shade(colour.ctx, [0.36, 0.942], [0.36, 0.868], [[0, '#4a060a'], [0.5, '#5c070c'], [0.54, '#9a1016'], [1, '#7c0b10']]), GLOSS);

  // the light guides: milky grey plastic, as wide as what is lit
  const upper = spots([[0.317, 0.99], [0.306, 1.004], [0.28, 1.0045], [0.287, 0.996], [0.276, 0.9595], [0.095, 0.9605], [0.0915, 0.946], [0.317, 0.9455]], 0.003);
  const lower = spots([[0.317, 0.9395], [0.09, 0.9405], [0.0865, 0.93], [0.273, 0.927], [0.277, 0.905], [0.289, 0.879], [0.31, 0.878], [0.314, 0.9]], 0.006);
  const joint = spots([[0.111, 0.9475], [0.0914, 0.9475], [0.0872, 0.932], [0.105, 0.932], [0.1065, 0.9405]]);
  for (const guide of [upper, lower, joint]) fill(guide, '#55585b', GLOSS);

  // the upper chamber: sloping walls, and a row of round LEDs, each in its own square
  const top = spots([[0.284, 0.997], [0.122, 0.998], [0.0975, 0.9625], [0.2735, 0.9625]]);
  fill(top, '#0b0c0d', SMOKE);
  fill(spots([[0.284, 0.997], [0.266, 0.991], [0.258, 0.9705], [0.2735, 0.9625]]), '#3a3d40', SMOKE);
  fill(spots([[0.2735, 0.9625], [0.258, 0.9705], [0.128, 0.9705], [0.107, 0.9625]]), '#2a2c2f', CLEAR);
  for (let i = 0; i < 5; i++) {
    const a = 0.241 - i * 0.0245;
    fill(spots([[a + 0.0112, 0.9925], [a - 0.0112, 0.9925], [a - 0.0112, 0.9725], [a + 0.0112, 0.9725]]), '#1c1e20', SMOKE);
    fill(disc(rearAt, a, 0.9825, 0.0092), '#34373a', CLEAR);
    fill(disc(rearAt, a, 0.9825, 0.0066), '#17191b', CLEAR);
    fill(disc(rearAt, a, 0.9825, 0.003), '#4d5155', CLEAR);
  }
  line(spots([[0.262, 0.9815], [0.127, 0.9815]]), '#0c0d0e', SMOKE, 0.0016);
  // the clear prism at its end
  fill(spots([[0.133, 0.9655], [0.1185, 0.992], [0.1, 0.963]]), '#44484c', CLEAR);
  fill(spots([[0.1185, 0.992], [0.1175, 0.966], [0.1, 0.963]]), '#787e84', CLEAR);

  // the lower one: upright flutes, over a floor that rises towards the badges
  const low = spots([[0.263, 0.923], [0.105, 0.925], [0.082, 0.908], [0.165, 0.885], [0.2, 0.8835], [0.281, 0.883]]);
  fill(low, '#0c0c0d', SMOKE);
  within(low, () => {
    for (let a = 0.09, i = 0; a < 0.285; a += 0.0072, i++) {
      const foot = a + 0.0075;
      fill(spots([[a, 0.914], [a + 0.0048, 0.914], [foot + 0.0048, 0.88], [foot, 0.88]]), '#2f3032', SMOKE);
      line(spots([[a, 0.916], [foot, 0.88]]), '#5b5e62', CLEAR, 0.0011);
    }
  });
  fill(spots([[0.108, 0.9235], [0.082, 0.908], [0.0925, 0.9235]]), '#6d7378', CLEAR);
  // its sill: a bright edge, then black
  line(spots([[0.284, 0.88], [0.2, 0.8795], [0.163, 0.881], [0.08, 0.904]]), '#5d6064', CLEAR, 0.0042);
  line(spots([[0.284, 0.8725], [0.2, 0.8705], [0.158, 0.873], [0.08, 0.893]]), DARK, GLOSS, 0.008);

  // the indicator: a dotted strip that follows the sill
  const strip: Spot[] = [[0.302, 0.858], [0.288, 0.8655], [0.2, 0.8635], [0.158, 0.8655], [0.079, 0.8845], [0.077, 0.873], [0.152, 0.8515], [0.2, 0.849], [0.296, 0.8505]];
  const dots = spots(strip, 0.003);
  fill(dots, '#3b3d3f', SMOKE);
  within(dots, () => {
    for (let a = 0.076; a < 0.305; a += 0.0034) line(spots([[a, 0.845], [a, 0.89]]), '#17181a', SMOKE, 0.0011);
    for (let y = 0.846; y < 0.888; y += 0.0034) line(spots([[0.31, y], [0.2, y - 0.0015], [0.156, y], [0.07, y + 0.0205]]), '#17181a', SMOKE, 0.0011);
  });
  line([...dots, dots[0]], '#6a6e72', CLEAR, 0.0011);

  // the bottom: level ribs, with LEDs behind them, and the corner by the tailgate ribbed the other way
  const foot = spots([[0.3, 0.846], [0.152, 0.8455], [0.148, 0.823], [0.306, 0.829]]);
  const corner = spots([[0.147, 0.8455], [0.079, 0.867], [0.078, 0.857], [0.118, 0.8225], [0.143, 0.8225]]);
  for (const [area, tone, slope] of [[foot, '#2b2d2f', 0], [corner, '#6a6d70', -0.1]] as const) {
    fill(area, '#0a0a0b', SMOKE);
    within(area, () => {
      for (let y = 0.815; y < 0.875; y += 0.0036) line(spots([[0.07, y - slope * 0.07], [0.31, y + slope * 0.17]]), tone, CLEAR, 0.0012);
      if (area === foot) for (let i = 0; i < 5; i++) for (let k = 0; k < 9; k++) fill(disc(rearAt, 0.166 + i * 0.026 + (k % 3) * 0.003, 0.831 + Math.floor(k / 3) * 0.004, 0.0008), '#74787c', CLEAR);
    });
    line([...area, area[0]], '#3d4043', CLEAR, 0.0011);
  }
  // the line that runs round all of it
  line(spots([[0.073, 0.9], [0.07, 0.853], [0.115, 0.8165], [0.17, 0.8165], [0.31, 0.823]]), '#54585c', CLEAR, 0.0014);

  /* and lit. The lens is too bright for a camera: yellow where it is strongest, red round that */
  const { ctx } = glow;
  // some of the light gets everywhere behind the lens
  const [u, v] = rearAt(0.24, 0.935);
  const spill = ctx.createRadialGradient(u * W, v * H, 0, u * W, v * H, 0.17 * metre);
  for (const [stop, tone] of [[0, 'rgb(70,2,3)'], [0.5, 'rgb(38,1,2)'], [1, 'rgb(8,0,0)']] as const) spill.addColorStop(stop, tone);
  ctx.fillStyle = spill;
  ctx.fillRect(0, 0, W, H);
  light(top, 'rgb(205,5,6)', 0.006);
  light(low, 'rgb(150,3,4)', 0.006);
  within(top, () => {
    // the wall nearest the guide is brighter, and the LEDs still show
    trace(ctx, spots([[0.284, 0.997], [0.258, 0.997], [0.25, 0.9625], [0.2735, 0.9625]]), true);
    ctx.fillStyle = shade(ctx, [0.28, 0.98], [0.25, 0.98], [[0, 'rgb(255,110,14)'], [1, 'rgba(205,5,6,0)']]);
    ctx.fill();
    for (let i = 0; i < 5; i++) {
      trace(ctx, disc(rearAt, 0.241 - i * 0.0245, 0.9825, 0.0088), true);
      ctx.strokeStyle = 'rgb(172,3,4)';
      ctx.lineWidth = 0.0012 * metre;
      ctx.stroke();
    }
  });
  within(low, () => {
    const fade = shade(ctx, [0.18, 0.924], [0.18, 0.883], [[0, 'rgba(230,8,8,.9)'], [1, 'rgba(90,1,2,0)']]);
    trace(ctx, low, true);
    ctx.fillStyle = fade;
    ctx.fill();
    for (let a = 0.09; a < 0.285; a += 0.0072) {
      trace(ctx, spots([[a, 0.918], [a + 0.0075, 0.88]]), false);
      ctx.strokeStyle = 'rgb(228,26,20)';
      ctx.lineWidth = 0.0011 * metre;
      ctx.stroke();
    }
  });
  const thin = spots([[0.2735, 0.9675], [0.128, 0.9675], [0.107, 0.967], [0.119, 0.9925], [0.115, 0.9925], [0.0965, 0.9617], [0.2755, 0.9617]]); // the line inside the upper bar, up to the prism
  const lit = [upper, lower, joint, thin];
  // the red round it, then its edge, then the guides themselves: they run into each other
  for (const guide of lit) light(guide, 'rgb(255,14,4)', 0.022);
  for (const guide of lit) {
    trace(ctx, guide, true);
    ctx.strokeStyle = 'rgb(255,52,4)';
    ctx.lineWidth = 0.0026 * metre;
    ctx.stroke();
  }
  const hot = shade(ctx, [0.317, 0.94], [0.09, 0.94], [[0, 'rgb(255,214,30)'], [0.22, 'rgb(255,196,8)'], [0.6, 'rgb(255,176,0)'], [1, 'rgb(255,160,0)']]);
  for (const guide of lit) {
    trace(ctx, guide, true);
    ctx.fillStyle = hot;
    ctx.fill();
  }
  // the slot between the bars, open at the outer end, and the hairline over the upper one
  for (const [path, wide] of [[[[0.32, 0.9425], [0.1085, 0.944]], 0.0052], [[[0.2885, 0.9975], [0.2765, 0.9603], [0.096, 0.9611]], 0.0013]] as [Spot[], number][]) {
    line(spots(path), DARK, GLOSS, wide);
    trace(ctx, spots(path), false);
    ctx.strokeStyle = wide > 0.002 ? 'rgb(150,4,4)' : 'rgb(60,2,2)';
    ctx.lineWidth = wide * metre;
    ctx.lineCap = 'butt';
    ctx.stroke();
  }
  return done();
}

function paintwork(size: number) {
  const [W, H] = [size, size / 2];
  const metre = (H * 0.5) / (SHEET.tub.y1 - SHEET.tub.y0); // pixels in a metre of the tub's height
  const { colour, finish, fill, line, cut, wash, done } = easel(W, H, metre);
  wash(FLASH_RED, PAINT);

  const { side, front, back } = TUB_AT;
  const GAP = '#1c0204';
  const gap = (spots: Spot[]) => line(spots, GAP, PLASTIC, 0.0065);

  /* road dirt, thrown up from the wheels and along the sills */
  const dirt = colour.ctx;
  let seed = 7;
  const chance = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const splash = (x: number, y: number, r: number, a: number) => {
    const [u, v] = side(x, y);
    dirt.fillStyle = `rgba(${74 + chance() * 30},${50 + chance() * 20},${30 + chance() * 12},${a})`;
    dirt.beginPath();
    dirt.arc(u * W, v * H, Math.max(0.6, r * metre), 0, 7);
    dirt.fill();
    finish.ctx.fillStyle = `rgba(0,220,0,${a})`;
    finish.ctx.beginPath();
    finish.ctx.arc(u * W, v * H, Math.max(0.6, r * metre), 0, 7);
    finish.ctx.fill();
  };
  for (const ctx of [dirt, finish.ctx]) {
    const from = down('tub', 0.52) * H;
    const to = down('tub', 0.15) * H;
    const fade = ctx.createLinearGradient(0, from, 0, to);
    const c = ctx === dirt ? '84,58,36' : '0,215,0';
    fade.addColorStop(0, `rgba(${c},0)`);
    fade.addColorStop(0.55, `rgba(${c},.2)`);
    fade.addColorStop(1, `rgba(${c},.75)`);
    ctx.fillStyle = fade;
    ctx.fillRect(0, from, W, to - from);
  }
  for (let i = 0; i < 1500; i++) {
    const behind = chance() < 0.75;
    const reach = chance() ** 1.8;
    const x = behind ? (chance() < 0.5 ? AXLE.front - 0.3 - reach * 0.75 : AXLE.rear - 0.25 - reach * 0.4) : 1.8 - chance() * 3.6;
    splash(x, 0.2 + chance() ** 2.4 * (0.72 - reach * 0.3), 0.002 + chance() ** 5 * 0.013, 0.35 + chance() * 0.55);
  }

  /* black below: the chin, the sills and the lower back */
  const low = (y: number, x0: number, x1: number): Spot[] => [side(x0, y), side(x1, y), side(x1, 0.14), side(x0, 0.14)];
  fill(low(0.168, 0.82, -0.95), '#0b0a0a', PLASTIC);

  /* the nose: its openings are holes, with a black edge to each */
  // the splitter, all the way across, and the line under the upper bumper
  fill([front(0, 0.2035), front(0.6, 0.2035), side(1.53, 0.2035), side(1.46, 0.2), side(1.46, 0.13), front(0, 0.13)], '#0b0b0c', PLASTIC);
  line([front(0, 0.414), front(0.3, 0.414), front(0.4, 0.416)], '#050505', PLASTIC, 0.011);
  for (const { edge } of Object.values(OPENINGS)) {
    const spots = edge.map(([z, y]) => front(z, y));
    line(edge[0][0] === 0 ? spots : [...spots, spots[0]], '#060607', GLOSS, 0.007);
    cut(edge[0][0] === 0 ? [[-0.01, spots[0][1]], ...spots, [-0.01, spots[spots.length - 1][1]]] : spots);
  }
  // the gap between the bonnet and the grille
  line([front(0, 0.7335), front(0.25, 0.733), front(0.445, 0.7305)], '#060607', PLASTIC, 0.006);
  // where the plate sits
  line([front(0, 0.56), front(0.27, 0.558), front(0.281, 0.548), front(0.281, 0.44), front(0.272, 0.43), front(0, 0.43)], '#7d060c', PAINT, 0.004);

  /* shut lines */
  gap([side(0.8, 0.95), side(0.79, 0.8), side(0.76, 0.55), side(0.7, 0.3), side(0.66, 0.21)]);
  gap([side(-0.3, 1.0), side(-0.285, 0.7), side(-0.28, 0.21)]);
  gap([side(-1.17, 1.06), side(-1.13, 0.9), side(-1.02, 0.7), side(-0.93, 0.52), side(-0.9, 0.3), side(-0.86, 0.21)]);
  gap([side(0.72, 0.235), side(-0.88, 0.235)]);
  // where the bumpers join the wings, and the bonnet's edge
  gap([front(0.752, 0.634), side(1.52, 0.622), side(1.44, 0.614), side(1.36, 0.596)]);
  // the bumper meets the lamp's outer corner, and the tailgate's edge runs in from its inner one
  gap([side(-1.42, 0.622), REAR.on(0.378, 0.814)]);
  gap([REAR.on(0.107, 0.812), back(0.49, 0.752), back(0.478, 0.741), back(0.455, 0.735), back(0, 0.735)]);

  /* the tail lamps are holes too */
  const lamp = REAR.edge.map(([a, y]) => REAR.on(a, y));
  line([...lamp, lamp[0]], '#060607', GLOSS, 0.006);
  cut(lamp);
  // the cabin's skin comes down behind them, and at the corner it is the outer one
  const same = REAR.edge.map(([a, y]): Spot => {
    // lower down it is out of sight, and is cut back further so that none of it shows in the gap
    const [x, , z] = REAR.place(a + (y > 1 ? 0 : a > 0.24 ? 0.025 : -0.025), y, 0);
    let [best, near] = [2, Infinity];
    for (let t = 1.8; t <= 3; t += 0.002) {
      const [cx, cz] = outline(CABIN, t, y);
      const far = Math.hypot(cx - x, cz - z);
      if (far < near) [best, near] = [t, far];
    }
    return [across('cabin', best), down('cabin', y)];
  });
  line([...same, same[0]], '#060607', GLOSS, 0.006);
  cut(same);

  /* the rear bumper: the shape itself is in `bumper` */
  const { frame, hole } = BUMPER;
  const onBack = (spots: [number, number][]) => spots.map(([z, y]) => back(z, y));
  // the diffuser's frame, and the lip that runs from it to the wheel
  fill([...onBack(frame), side(-1.7, 0.286), side(-1.6, 0.286), side(-1.6, 0.24), back(0, 0.24)], '#08080a', GLOSS);
  line([...onBack(frame), side(-1.7, 0.286), side(-1.6, 0.286)], GAP, PLASTIC, 0.004);
  // slim red reflectors, in black slots
  const reflector = rounded([[0.553, 0.428], [0.728, 0.411], [0.738, 0.4], [0.722, 0.376], [0.572, 0.391]], 0.005);
  fill(onBack(reflector), '#b00d16', [1, 0.16, 0.1]);
  for (let y = 0.374; y < 0.43; y += 0.0075) line(onBack([[0.57, y + 0.008], [0.72, y - 0.006]]), '#d3212b', [1, 0.16, 0.1], 0.0016);
  line([...onBack(reflector), back(...reflector[0])], '#0a0506', GLOSS, 0.0055);
  // parking sensors
  for (const [z, y] of [[0.25, 0.65], [0.61, 0.632]]) {
    const ring = Array.from({ length: 25 }, (_, k): Spot => back(z + Math.cos((k / 12) * Math.PI) * 0.0115, y + Math.sin((k / 12) * Math.PI) * 0.0115));
    line(ring, '#6d060b', PAINT, 0.0028);
  }
  // the diffuser is an opening
  const mouth = onBack(hole.edge);
  cut([[1.01, mouth[0][1]], ...mouth, [1.01, mouth[mouth.length - 1][1]]]);

  /* the wheel arches are holes */
  for (const axle of [AXLE.front, AXLE.rear]) {
    const round = Array.from({ length: 40 }, (_, i): Spot => {
      const a = (i / 39) * Math.PI * 1.24 - 0.12 * Math.PI;
      return side(axle + Math.cos(a) * AXLE.arch, Math.max(0.135, AXLE.y + Math.sin(a) * AXLE.arch));
    });
    line(round, '#0a0809', PLASTIC, 0.012);
    cut([...round, side(axle - AXLE.arch * 0.92, 0.1), side(axle + AXLE.arch * 0.92, 0.1)]);
  }

  /* the cabin: black round the glass, then holes where the glass goes */
  const glassSide = CABIN_AT.side;
  /** The edges under the roof, as curves: few points would show as corners. */
  const under = (curve: Curve, from: number, to: number): [number, number][] =>
    Array.from({ length: 21 }, (_, i) => from + ((to - from) * i) / 20).map((v) => [v, read(curve, v)]);
  const rail: Spot[] = [
    ...under([[-1.03, 1.382], [-0.7, 1.405], [-0.3, 1.404], [0.05, 1.37]], 0.05, -1.03),
    [-1.14, 1.29], [-1.3, 1.175], [-1.24, 1.115], [-1.16, 1.074], [-0.7, 1.036], [-0.3, 1.012], [0.4, 0.978],
  ].map(([x, y]) => glassSide(x, y));
  // `pillar` ends at the corner under the roof, its 25th point
  const windows = soften([...pillar([0.79, 0.972], [0.227, 1.332]), ...rail], 24, 0.1, 0.26);
  fill(windows, '#070708', GLOSS, 0.012);
  // both edges of the red pillar are straight, and as far apart at the roof as at the bonnet
  const facing = (list: [number, number][]) => list.map(([z, y]) => CABIN_AT.front(z, y));
  const screen = soften([...facing(under([[-0.2, 1.389], [0, 1.392], [0.2, 1.389], [0.43, 1.374]], 0, 0.43)), ...pillar([0.995, 0.87], [0.284, 1.347]).reverse(), ...facing([[0, 0.87]])], 21, 0.1, 0.045);
  fill(screen, '#070708', GLOSS, 0.008);
  const rear: Spot[] = [CABIN_AT.back(0, 1.375), CABIN_AT.back(0.42, 1.37), CABIN_AT.back(0.5, 1.34), CABIN_AT.back(0.6, 1.13), CABIN_AT.back(0.58, 1.095), CABIN_AT.back(0, 1.085)];
  fill(rear, '#070708', GLOSS, 0.008);
  const at = (list: [number, number][]) => list.map(([x, y]) => glassSide(x, y));
  // front door, rear door, and the small fixed pane behind it
  cut(soften([...pillar([0.69, 0.998], [0.182, 1.313]), ...at([...under([[-0.24, 1.384], [0, 1.354], [0.182, 1.313]], 0, -0.24), [-0.235, 1.025], [0.35, 0.998]])], 24, 0.09, 0.2));
  cut(at([[-0.345, 1.386], [-0.7, 1.385], [-0.985, 1.363], [-1.08, 1.27], [-1.125, 1.105], [-0.75, 1.06], [-0.345, 1.032]]));
  cut(at([[-1.125, 1.265], [-1.262, 1.172], [-1.215, 1.125], [-1.16, 1.112]]));
  cut(soften([...facing(under([[-0.2, 1.365], [0, 1.368], [0.2, 1.365], [0.42, 1.35]], 0, 0.42)), ...pillar([0.872, 0.975], [0.339, 1.327]).reverse(), ...facing([[0, 0.972]])], 21, 0.085, 0.036));
  cut([CABIN_AT.back(0, 1.345), CABIN_AT.back(0.4, 1.34), CABIN_AT.back(0.46, 1.32), CABIN_AT.back(0.555, 1.14), CABIN_AT.back(0, 1.115)]);

  return done();
}

/** A small flat badge or plate. */
function badge(width: number, height: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void) {
  const el = document.createElement('canvas');
  el.width = 512;
  el.height = Math.round((512 * height) / width);
  draw(el.getContext('2d')!, el.width, el.height);
  const map = once(new CanvasTexture(el));
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  return { geometry: new PlaneGeometry(width, height), map };
}

/* ---------- the parts that aren't skin ---------- */

/**
 * The VW badge under a matte black cover: a moulded ring and letters, with the dark badge showing through the openings.
 * Measured from a photo of the cover, as shares of its radius. It faces +z, with the back of the letters at 0.
 */
function emblem(radius: number) {
  const RING = 0.862; // the ring's inner edge
  const EDGE = 0.94; // where the letters' sheet ends, and the rounded rim takes over
  const slope = 0.045; // how far the edges lean out, from the face down
  const shape = new Shape().absarc(0, 0, EDGE, 0, Math.PI * 2, false);
  /** An opening: straight from point to point, but round the ring from the last one back to the first. */
  const opening = (...points: [number, number][]) => {
    const hole = new Path(points.map(([x, y]) => new Vector2(x, y)));
    const [from, to] = [points[points.length - 1], points[0]].map(([x, y]) => Math.atan2(y, x));
    hole.absarc(0, 0, RING, from, to, Math.sin(to - from) < 0);
    shape.holes.push(hole);
  };
  /** A point on the ring's inner edge, so far to the side. */
  const rim = (x: number, up: 1 | -1): [number, number] => [x, up * Math.sqrt(RING ** 2 - x ** 2)];
  opening(rim(-0.212, 1), [0, 0.409], rim(0.212, 1)); // in the V
  opening(rim(0.214, -1), [0, -0.303], rim(-0.214, -1)); // under the W
  for (const s of [-1, 1]) {
    opening(rim(s * 0.41, 1), [s * 0.075, 0.05], [s * 0.288, -0.408], rim(s * 0.694, 1)); // between the V and the W
    opening(rim(s * 0.832, 1), rim(s * 0.408, -1)); // outside the W
  }
  const [deep, high] = [0.03, 0.08];
  const top = deep + high;
  const round = Array.from({ length: 7 }, (_, i) => (i / 6) * (Math.PI / 2)).map((a) => new Vector2(0.965 + 0.035 * Math.sin(a), top - 0.05 * (1 - Math.cos(a))));
  const face = mergeGeometries([
    new ExtrudeGeometry(shape, { depth: deep, bevelSize: slope, bevelThickness: high, bevelSegments: 1, curveSegments: 40 }),
    // a lathe turns round y: stood up to face +z. It overlaps the sheet, a hair above it, so no gap shows
    new LatheGeometry([new Vector2(1, -high), ...round.reverse(), new Vector2(EDGE + 0.01, top), new Vector2(EDGE - 0.01, top)], 80).rotateX(Math.PI / 2).translate(0, 0, 0.006).toNonIndexed(),
  ]);
  // the face is very slightly domed: only its shading, so that light slides over it
  const [at, normal] = [face.attributes.position, face.attributes.normal];
  const n = new Vector3();
  for (let i = 0; i < at.count; i++) {
    n.fromBufferAttribute(normal, i);
    if (n.z < 0.5) continue; // the openings' slopes
    n.x += at.getX(i) * 0.3;
    n.y += at.getY(i) * 0.3;
    normal.setXYZ(i, ...n.normalize().toArray());
  }
  const back = mergeGeometries([
    new CylinderGeometry(0.97, 0.97, 0.52, 48).rotateX(Math.PI / 2).translate(0, 0, -0.25), // deep enough to reach the grille
    box(0.15, 0.024, 0.01, 0, 0.05, top - 0.002), // the seam between the V and the W
  ]);
  return { face: face.scale(radius, radius, radius), back: back.scale(radius, radius, radius) };
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new BoxGeometry(w, h, d).translate(x, y, z);
const V = (x: number, y: number, z: number) => new Vector3(x, y, z);
/** A limb: a capsule from one point to another. */
const limb = (from: Vector3, to: Vector3, r: number) => {
  const way = to.clone().sub(from);
  const middle = from.clone().add(to).multiplyScalar(0.5);
  return new CapsuleGeometry(r, way.length(), 5, 12).applyQuaternion(new Quaternion().setFromUnitVectors(V(0, 1, 0), way.normalize())).translate(middle.x, middle.y, middle.z);
};

/** Black five-spoke alloys, each spoke split in two, with a red caliper behind them. */
function wheel() {
  // turned around z, with the outer face towards +z
  const lathe = (points: [number, number][]) => new LatheGeometry(points.map(([r, z]) => new Vector2(r, z)), 56).rotateX(Math.PI / 2);
  const tyre = lathe([[0.208, -0.092], [0.25, -0.1], [0.288, -0.094], [0.302, -0.07], [0.302, 0.07], [0.288, 0.094], [0.262, 0.1], [0.258, 0.097], [0.24, 0.099], [0.222, 0.095], [0.208, 0.086]]);
  const spokes: BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) {
    for (const side of [-1, 1]) {
      const spoke = new BoxGeometry(1, 1, 1, 10, 2, 1);
      const at = spoke.attributes.position;
      for (let j = 0; j < at.count; j++) {
        const f = at.getX(j) + 0.5; // 0 at the hub
        const across = at.getY(j) * 2;
        const wide = 0.0155 - 0.0068 * ease(0, 0.6, f) + 0.004 * ease(0.88, 1, f);
        const r = 0.03 + 0.176 * f;
        // out along one line, then leaning away from its twin; a ridge down the middle, and dished towards the hub
        const x = r;
        const y = side * (0.0085 + 0.0435 * f) + across * wide;
        const front = at.getZ(j) > 0;
        const ridge = front ? 0.0075 * (1 - Math.abs(across)) : 0;
        at.setXYZ(j, x, y, front ? 0.05 + 0.024 * f ** 1.6 + ridge : 0.03 + 0.03 * f);
      }
      spoke.computeVertexNormals();
      spokes.push(spoke.rotateZ(Math.PI / 2 + (i / 5) * Math.PI * 2));
    }
  }
  const nuts = Array.from({ length: 5 }, (_, i) => {
    const a = Math.PI / 2 + ((i + 0.5) / 5) * Math.PI * 2;
    return new CylinderGeometry(0.0065, 0.0065, 0.012, 6).rotateX(Math.PI / 2).translate(Math.cos(a) * 0.049, Math.sin(a) * 0.049, 0.052);
  });
  const rim = mergeGeometries([
    ...spokes,
    lathe([[0.186, 0.05], [0.196, 0.07], [0.2, 0.086], [0.21, 0.092], [0.216, 0.088], [0.214, 0.078]]),
    new CylinderGeometry(0.062, 0.066, 0.026, 32).rotateX(Math.PI / 2).translate(0, 0, 0.044),
  ]);
  const cap = mergeGeometries([new TorusGeometry(0.0285, 0.0016, 6, 32).translate(0, 0, 0.0605), ...nuts]);
  const dark = mergeGeometries([lathe([[0.2, 0.07], [0.196, -0.09]]), new CircleGeometry(0.2, 32).translate(0, 0, -0.045), new CylinderGeometry(0.029, 0.029, 0.03, 28).rotateX(Math.PI / 2).translate(0, 0, 0.0455)]);
  // what doesn't turn with it
  const disc = mergeGeometries([new CylinderGeometry(0.138, 0.138, 0.018, 48).rotateX(Math.PI / 2).translate(0, 0, -0.012), new CylinderGeometry(0.075, 0.08, 0.04, 32).rotateX(Math.PI / 2).translate(0, 0, 0)]);
  const arc = new Shape();
  arc.absarc(0, 0, 0.158, -0.42, 0.42, false);
  arc.absarc(0, 0, 0.088, 0.36, -0.36, true);
  const caliper = new ExtrudeGeometry(arc, { depth: 0.04, bevelEnabled: true, bevelSize: 0.005, bevelThickness: 0.005, bevelSegments: 2, curveSegments: 10 }).translate(0, 0, -0.018);
  return { tyre, rim, cap, dark, disc, caliper };
}

/** PJ, from the seat up. The arms are redrawn as the wheel turns. */
function makeDriver(look: Driver, dress: (color: string | number, rough: number) => MeshStandardMaterial) {
  const group = new Group();
  const skinTone = dress(look.skin, 0.55);
  const shirt = dress(look.shirt, 0.85);
  const hairTone = dress(look.hair, 0.7);
  group.add(new Mesh(mergeGeometries([
    // a chest that narrows to the waist, and shoulders
    new CapsuleGeometry(0.135, 0.25, 8, 20).scale(0.82, 1, 1.22).rotateZ(0.2).translate(-0.235, 0.74, 0),
    limb(V(-0.255, 0.94, -0.15), V(-0.255, 0.94, 0.15), 0.066),
  ]), shirt));
  // a V collar, with a line along it
  const neckline = (s: number, off: number) => new CatmullRomCurve3([V(-0.318 - off, 0.985, 0), V(-0.292, 0.998 + off, s * (0.052 + off)), V(-0.238, 1.002 + off, s * (0.068 + off)), V(-0.186 + off, 0.974, s * 0.052), V(-0.158 + off, 0.93, s * 0.029), V(-0.14 + off, 0.882 - off, s * 0.002)]);
  group.add(new Mesh(mergeGeometries([-1, 1].map((s) => new TubeGeometry(neckline(s, 0), 28, 0.0145, 8))), shirt));
  if (look.trim) group.add(new Mesh(mergeGeometries([-1, 1].map((s) => new TubeGeometry(neckline(s, 0.0115), 28, 0.0052, 6))), dress(look.trim, 0.6)));

  const head = new Group();
  head.position.set(-0.235, 1.115, 0);
  /** Swells of the head: where each one is, and how far it reaches forwards, up and to the side. */
  const swells: [number, number, number, number, number, number][] = [
    [0, 0.055, 0, 0.102, 0.11, 0.088], // the skull
    [0.02, -0.014, 0, 0.081, 0.081, 0.0765], // the jaw
    [0.056, 0.004, 0.034, 0.04, 0.036, 0.037], // the cheeks
    [0.056, 0.004, -0.034, 0.04, 0.036, 0.037],
  ];
  const MIDDLE = V(0.008, 0.022, 0);
  /** How far the skin is from the middle of the head, that way: all the swells, melted together. */
  const skinAt = (d: Vector3) => {
    let sum = 0;
    for (const [x, y, z, a, b, c] of swells) {
      const [ox, oy, oz] = [(MIDDLE.x - x) / a, (MIDDLE.y - y) / b, (MIDDLE.z - z) / c];
      const [dx, dy, dz] = [d.x / a, d.y / b, d.z / c];
      const [p, q, k] = [dx * dx + dy * dy + dz * dz, ox * dx + oy * dy + oz * dz, ox * ox + oy * oy + oz * oz - 1];
      const inside = q * q - p * k;
      if (inside > 0) sum += Math.exp(((-q + Math.sqrt(inside)) / p) * 260);
    }
    return Math.log(sum) / 260;
  };
  /** A sheet round the head, so far off the skin: less than nothing is under it, and out of sight. */
  const around = (fine: number, off: (p: Vector3, d: Vector3) => number) => {
    const sheet = new SphereGeometry(1, fine, Math.round(fine * 0.75));
    const at = sheet.attributes.position;
    const d = new Vector3();
    const p = new Vector3();
    for (let i = 0; i < at.count; i++) {
      d.fromBufferAttribute(at, i).normalize();
      const reach = skinAt(d);
      p.copy(MIDDLE).addScaledVector(d, reach);
      p.addScaledVector(d, off(p, d));
      at.setXYZ(i, p.x, p.y, p.z);
    }
    sheet.computeVertexNormals();
    return sheet;
  };
  const flesh = mergeGeometries([
    around(64, () => 0),
    new CapsuleGeometry(0.052, 0.1, 6, 16).translate(-0.022, -0.09, 0),
    // ears and a broad nose
    ...[-1, 1].map((s) => new SphereGeometry(0.024, 14, 10).scale(0.85, 1.25, 0.45).translate(-0.004, 0.03, s * 0.09)),
    new SphereGeometry(0.0165, 16, 12).scale(1.05, 1.6, 0.95).translate(0.103, 0.028, 0),
    new SphereGeometry(0.0125, 14, 10).scale(1, 0.85, 1.7).translate(0.104, 0.0155, 0),
  ]);
  head.add(new Mesh(flesh, skinTone));

  /** A lock of hair, or half a moustache: a tube that swells and then runs out to a point. */
  const lock = (points: Vector3[], thick: number, steps = 9) => {
    const curve = new CatmullRomCurve3(points);
    const tube = new TubeGeometry(curve, steps, thick, 6);
    const at = tube.attributes.position;
    const middle = new Vector3();
    for (let i = 0; i < at.count; i++) {
      const f = Math.floor(i / 7) / steps;
      curve.getPointAt(f, middle);
      const k = 0.65 + 0.35 * Math.sin(Math.min(1, f * 2) * (Math.PI / 2)) - 0.88 * ease(0.45, 1, f);
      at.setXYZ(i, middle.x + (at.getX(i) - middle.x) * k, middle.y + (at.getY(i) - middle.y) * k, middle.z + (at.getZ(i) - middle.z) * k);
    }
    return tube;
  };
  let seed = 5;
  const any = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  // thick and wavy. A lumpy mass over the scalp, highest on top and wide over the ears; it dives under the skin along the hairline
  const mass = (p: Vector3, d: Vector3) => {
    const a = Math.abs(p.z);
    const face = ease(-0.01, 0.045, p.x); // 1 at the front of the head
    const line = 0.113 + 0.05 * ease(0.055, 0.085, a) * -1 + 0.004 * Math.sin(p.z * 70 + 0.6);
    const above = p.y - (line * face + (p.x < -0.045 ? -0.05 : 0.034) * (1 - face));
    const grows = ease(-0.004, 0.012, above);
    const full = 0.006 + 0.03 * ease(0.35, 0.95, d.y) + 0.021 * ease(0.45, 0.9, Math.abs(d.z)) * ease(-0.05, 0.4, d.y) + 0.012 * ease(0.2, 0.8, -d.x);
    const wave = 0.0045 * Math.sin(p.z * 58 + Math.sin(p.x * 46) * 1.8) + 0.004 * Math.sin(p.x * 64 + p.y * 38 + Math.sin(p.z * 52) * 1.6);
    return -0.005 * (1 - grows) + grows * (full * ease(0, 0.045, above) + 0.004 + wave * ease(0.008, 0.03, above));
  };
  const hair: BufferGeometry[] = [around(96, mass)];
  // and locks that lie along it, combed back and to the sides, waving as they go, with their ends turned out
  const way = new Vector3();
  const spot = new Vector3();
  const on = (d: Vector3, more: number) => {
    const reach = skinAt(d);
    spot.copy(MIDDLE).addScaledVector(d, reach);
    return V(0, 0, 0).copy(spot).addScaledVector(d, mass(spot, d) + more);
  };
  for (let i = 0; i < 215; i++) {
    const front = i < 52;
    const loose = i % 5 === 0; // stands off the rest, and curls out at the end
    const up = front ? 0.98 + any() * 0.2 : 0.1 + any() ** 0.8 * 1.35;
    const round = front ? (any() - 0.5) * 2.1 : (any() - 0.5) * 6.28;
    const d = V(Math.cos(up) * Math.cos(round), Math.sin(up), Math.cos(up) * Math.sin(round));
    if (!front && (d.x > 0.42 || (d.y < 0.34 && d.x > -0.05))) continue; // the face, the ears
    // from the forehead back over the top and off to one side; further back, down
    way.set(-0.75, front ? 0.45 : -0.55, 0.3 + d.z * 0.9 + (any() - 0.5) * 0.7);
    const wander = 0.07 + any() * (loose ? 0.3 : 0.13);
    const phase = any() * 6;
    const points: Vector3[] = [];
    const steps = 6;
    const long = 0.62 + any() * 0.4;
    for (let k = 0; k <= steps; k++) {
      const f = k / steps;
      points.push(on(d, loose ? 0.002 + 0.024 * f * f + 0.008 * Math.sin(f * 4) : 0.0005 + 0.0015 * Math.sin(f * 3) + (k === steps ? 0.003 + any() * 0.007 : 0)));
      const ahead = way.clone().addScaledVector(d, -way.dot(d)).normalize();
      const aside = V(0, 0, 0).crossVectors(d, ahead);
      d.addScaledVector(ahead, long / steps).addScaledVector(aside, Math.cos(f * 7 + phase) * wander).normalize();
    }
    hair.push(lock(points, 0.0072 + any() * 0.0052, 14));
  }
  const crown = new Mesh(mergeGeometries(hair.map((g) => g.toNonIndexed())), hairTone);
  head.add(crown);

  // strong brows, which show over the glasses
  const bristle: BufferGeometry[] = [-1, 1].map((s) => lock([V(0.1, 0.0815, s * 0.013), V(0.1015, 0.087, s * 0.03), V(0.091, 0.086, s * 0.049), V(0.078, 0.079, s * 0.062)], 0.0062));
  if (look.beard) {
    bristle.push(
      // full on the chin, a line along the jaw and up to the ears, and open under the lip. The cheeks are bare
      around(150, (p) => {
        const a = Math.abs(p.z);
        const rough = 0.0016 * Math.sin(a * 520 + p.x * 340) + 0.0012 * Math.sin(p.y * 610 + a * 270);
        const jaw = ease(-0.004, 0.008, -0.052 + 0.82 * Math.max(0, 0.052 - p.x) + rough - p.y);
        const beside = ease(0, 0.005, 0.0105 - Math.abs(a - 0.0385) + rough) * ease(0.004, 0.012, -p.y) * ease(0.045, 0.055, p.x);
        const chin = ease(-0.003, 0.006, -0.045 + rough - p.y) * ease(0.03, 0.05, p.x);
        const burns = ease(-0.004, 0.003, p.x + rough) * ease(0.028, 0.021, p.x + rough) * ease(0.055, 0.065, a);
        const there = Math.max(jaw, beside, chin, burns) * ease(0.072, 0.06, p.y) * ease(-0.04, -0.028, p.x);
        return -0.004 + 0.0115 * there;
      }),
      new SphereGeometry(0.0085, 12, 8).scale(0.6, 0.8, 1.2).translate(0.0995, -0.036, 0),
      // the moustache is thick, and comes down either side to meet it
      ...[-1, 1].map((s) => lock([V(0.104, 0.0015, s * 0.0015), V(0.1065, 0.003, s * 0.013), V(0.099, -0.005, s * 0.0265), V(0.0895, -0.021, s * 0.0365), V(0.084, -0.04, s * 0.041)], 0.0088, 12)),
    );
  }
  head.add(new Mesh(mergeGeometries(bristle.map((g) => g.toNonIndexed())), hairTone));
  const lip = dress(new Color(look.skin).lerp(new Color('#c2636c'), 0.55).getHex(), 0.45);
  head.add(new Mesh(mergeGeometries([new CapsuleGeometry(0.0062, 0.021, 5, 12).rotateX(Math.PI / 2).translate(0.0985, -0.0215, 0), new CapsuleGeometry(0.004, 0.026, 4, 10).rotateX(Math.PI / 2).translate(0.1, -0.0125, 0)]), lip));

  if (look.glasses) {
    // thick geometric sunglasses: eight-sided outside, rounder round the lenses. Traced from the front, in thousandths of half their width
    const wide = 0.0755;
    const outer: [number, number][] = [[0, 152], [98, 152], [275, 256], [757, 256], [860, 223], [1000, 152], [1000, -68], [937, -190], [826, -300], [722, -347], [344, -347], [253, -308], [143, -150], [83, -20], [41, 18], [0, 20]];
    const glass: [number, number][] = [[207, 165], [285, 191], [675, 191], [782, 162], [858, 97], [862, -124], [798, -220], [702, -295], [358, -300], [262, -262], [180, -124], [141, 69]];
    const frame = new Shape([...outer, ...outer.slice(1, -1).reverse().map(([a, b]) => [-a, b] as [number, number])].map(([a, b]) => new Vector2(a, b).multiplyScalar(wide / 1000)));
    const holes = [1, -1].map((s) => new Shape(new CatmullRomCurve3(glass.map(([a, b]) => V((s * a * wide) / 1000, (b * wide) / 1000, 0)), true, 'centripetal').getPoints(44).map((p) => new Vector2(p.x, p.y))));
    frame.holes.push(...holes);
    /** From flat to the curve of a face, and turned to look along +x. */
    const worn = (g: BufferGeometry, off: number) => {
      const at = g.attributes.position;
      for (let i = 0; i < at.count; i++) {
        const [a, b, c] = [at.getX(i), at.getY(i), at.getZ(i)];
        at.setXYZ(i, 0.1165 + off + c - 3.6 * a * a, 0.0515 + b, -a);
      }
      g.computeVertexNormals();
      return g;
    };
    const rims = worn(new ExtrudeGeometry(frame, { depth: 0.0055, bevelEnabled: true, bevelSize: 0.0011, bevelThickness: 0.0014, bevelSegments: 2, curveSegments: 12 }), 0);
    const arms = [-1, 1].map((s) => limb(V(0.1, 0.0585, s * 0.0735), V(-0.004, 0.052, s * 0.0945), 0.0046));
    head.add(new Mesh(mergeGeometries([rims, ...arms.map((g) => g.toNonIndexed())]), dress(look.glasses, 0.14)));
    const panes = new MeshStandardMaterial({ color: 0x14161c, roughness: 0.06, metalness: 0.25, envMap: shirt.envMap, envMapIntensity: 1.5, side: DoubleSide });
    head.add(new Mesh(mergeGeometries(holes.map((hole) => worn(new ShapeGeometry(hole, 12), 0.0022))), panes));
  }
  group.add(head);

  const arms = new Group();
  group.add(arms);
  const sleeves = new Mesh(new BufferGeometry(), shirt);
  const forearms = new Mesh(new BufferGeometry(), skinTone);
  arms.add(sleeves, forearms);
  return {
    group,
    head,
    crown,
    /** Moves the hands to these two places on the wheel. */
    hold(hands: Vector3[]) {
      const upper: BufferGeometry[] = [];
      const lower: BufferGeometry[] = [];
      hands.forEach((hand, i) => {
        const s = i ? 1 : -1;
        const shoulder = V(-0.25, 0.935, s * 0.185);
        // the elbow hangs below the line from the shoulder to the hand, and out to the side
        const reach = shoulder.distanceTo(hand);
        const bend = Math.sqrt(Math.max(0.0004, 0.295 ** 2 - (reach / 2) ** 2));
        const elbow = shoulder.clone().add(hand).multiplyScalar(0.5).add(V(-0.15, -0.85, s * 0.5).normalize().multiplyScalar(bend));
        const cuff = shoulder.clone().lerp(elbow, 0.72);
        upper.push(limb(shoulder, cuff, 0.05));
        lower.push(limb(cuff, elbow, 0.04), limb(elbow, hand, 0.034), new SphereGeometry(0.043, 14, 10).scale(1, 1.05, 0.8).translate(hand.x, hand.y, hand.z));
      });
      sleeves.geometry.dispose();
      forearms.geometry.dispose();
      sleeves.geometry = mergeGeometries(upper);
      forearms.geometry = mergeGeometries(lower);
    },
  };
}

/** The sun in wet paint is hundreds of times too bright for the glow pass, which would drown the car in it. */
const tame = (group: Group) => {
  group.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const material = o.material as Material;
    if (material.userData.tame) return;
    material.userData.tame = true;
    const before = material.onBeforeCompile;
    material.onBeforeCompile = (shader, renderer) => {
      before.call(material, shader, renderer);
      shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', '#include <opaque_fragment>\ngl_FragColor.rgb = min(gl_FragColor.rgb, vec3(1.25));');
    };
    // three shares programs between materials whose onBeforeCompile reads the same, and these all do
    material.customProgramCacheKey = () => `polo:${before.toString()}`;
  });
};

/* ---------- all of it together ---------- */

/** `env` is what the paint reflects. `size` is how wide the sheet of paintwork is, in pixels. */
export function makePolo(look: Driver, env: Texture, size: number): Polo {
  const group = new Group();
  const body = new Group();
  group.add(body);
  const lit = (color: string | number, rough: number, metal = 0, shine = 1) => new MeshStandardMaterial({ color, roughness: rough, metalness: metal, envMap: env, envMapIntensity: shine });
  const add = (geometry: BufferGeometry, material: Material, to: Group = body) => {
    const mesh = new Mesh(geometry, material);
    to.add(mesh);
    return mesh;
  };

  const sheets = paintwork(size);
  const paint = new MeshPhysicalMaterial({
    map: sheets.map,
    roughnessMap: sheets.finish,
    metalnessMap: sheets.finish,
    clearcoatMap: sheets.finish,
    roughness: 1,
    metalness: 1,
    clearcoat: 1,
    clearcoatRoughness: 0.14,
    emissiveMap: sheets.glow,
    emissive: 0xffffff,
    emissiveIntensity: 1.5,
    alphaTest: 0.5,
    envMap: env,
    envMapIntensity: 0.75,
  });
  const plain = new MeshPhysicalMaterial({ color: FLASH_RED, roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.14, envMap: env, envMapIntensity: 0.75 });
  const black = lit(0x0b0b0c, 0.6, 0, 0.7);
  const trim = new MeshLambertMaterial({ color: 0x0b0b0d });
  const inside = new MeshStandardMaterial({ color: 0x0c0c0e, roughness: 0.9, map: sheets.map, alphaTest: 0.5, side: BackSide, envMap: env, envMapIntensity: 0.5 });
  inside.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', 'diffuseColor.a = texture2D(map, vMapUv).a;');
  };

  // the tub's lid is the bonnet: behind the windscreen it is cut away
  const shut = skin('tub', (x, y, _z, t, lid) => (lid ? t < 0.962 : !(x < -1.655 && y < 0.694) && !(x < -1.5 && y < 0.265)));
  const tub = mergeGeometries([shut, bumper()]); // the rear bumper has a skin of its own
  const shell = mergeGeometries([both(tub), both(skin('cabin'))]);
  add(shell, paint);
  add(shell, inside);

  /* the nose's openings: each has walls going in, and a floor with its grille or lamp on it */
  const front = facework(size);
  const nook = new MeshPhysicalMaterial({ map: front.map, roughnessMap: front.finish, metalnessMap: front.finish, clearcoatMap: front.finish, roughness: 1, metalness: 1, clearcoat: 1, clearcoatRoughness: 0.1, emissiveMap: front.glow, emissive: 0xffffff, emissiveIntensity: 1.5, envMap: env, envMapIntensity: 0.75 });
  /** A place on the nose, so far in from the surface. */
  const into = (z: number, y: number, deep: number): [number, number, number] => {
    const [x, out] = outline(TUB, ahead(z, y), y, deep);
    return [x, y, out];
  };
  const patch = ({ edge }: { edge: Spot[] }, deep: number, uvOf: (z: number, y: number) => Spot) => {
    const zs = edge.map(([z]) => z);
    const [z0, z1] = [Math.min(...zs), Math.max(...zs)];
    /** How low and how high the opening is there: the patch must not stand out past it, or it would come through the bonnet. */
    const span = (z: number): [number, number] => {
      const met: number[] = [];
      edge.forEach(([za, ya], i) => {
        const [zb, yb] = edge[(i + 1) % edge.length];
        if (za !== zb && Math.min(za, zb) <= z && z <= Math.max(za, zb)) met.push(ya + ((yb - ya) * (z - za)) / (zb - za));
      });
      return [Math.min(...met) - 0.003, Math.max(...met) + 0.003];
    };
    const sheet = new PlaneGeometry(1, 1, 48, 8);
    const [p, uv] = [sheet.attributes.position, sheet.attributes.uv];
    for (let i = 0; i < p.count; i++) {
      const z = z1 + (z0 - z1) * (p.getX(i) + 0.5);
      const [y0, y1] = span(clamp(z, z0 + 0.001, z1 - 0.001));
      const y = y0 + (y1 - y0) * (p.getY(i) + 0.5);
      p.setXYZ(i, ...into(z, y, deep));
      const [u, v] = uvOf(z, y);
      uv.setXY(i, u, 1 - v);
    }
    sheet.computeVertexNormals();
    return sheet;
  };
  /** The tail lamps' inside, or the lens over it: a sheet that follows the skin, so far in. */
  const behind = (deep: number, uvOf: (a: number, y: number) => Spot) => {
    const { a0, a1, y0, y1 } = REAR.sheet;
    const sheet = new PlaneGeometry(1, 1, 36, 14);
    const [p, uv] = [sheet.attributes.position, sheet.attributes.uv];
    for (let i = 0; i < p.count; i++) {
      const [a, y] = [a0 + (a1 - a0) * (p.getX(i) + 0.5), y0 + (y1 - y0) * (p.getY(i) + 0.5)];
      p.setXYZ(i, ...REAR.place(a, y, deep));
      const [u, v] = uvOf(a, y);
      uv.setXY(i, u, 1 - v);
    }
    sheet.computeVertexNormals();
    return sheet;
  };
  const rear = rearwork(size);
  const cluster = nook.clone();
  Object.assign(cluster, { map: rear.map, roughnessMap: rear.finish, metalnessMap: rear.finish, clearcoatMap: rear.finish, emissiveMap: rear.glow, emissiveIntensity: 1.7 });
  add(both(behind(REAR.depth, rearAt)), cluster);

  const walls: number[] = [];
  // the openings' own walls, and the sides of the fog lamp's plate, which stands forward of its vent's floor
  for (const { edge, from, depth, place } of [...Object.values(OPENINGS).map((hole) => ({ ...hole, from: 0.0015, place: into })), { edge: FOG.plate.edge, from: FOG.plate.depth, depth: OPENINGS.vent.depth, place: into }, { ...REAR, from: 0.0015 }, { ...BUMPER.hole, place: rearward }]) {
    const open = edge[0][0] === 0; // carries on into the other half
    // a hair outside the hole and under the skin, so that no light gets through where they meet
    const rim = edge.map(([z, y], i): Spot => {
      const [za, ya] = edge[open ? Math.max(0, i - 1) : (i + edge.length - 1) % edge.length];
      const [zb, yb] = edge[open ? Math.min(edge.length - 1, i + 1) : (i + 1) % edge.length];
      const long = Math.hypot(zb - za, yb - ya) || 1;
      return [Math.max(0, z - (0.003 * (yb - ya)) / long), y + (0.003 * (zb - za)) / long];
    });
    rim.forEach(([z0, y0], i) => {
      if (open && i === rim.length - 1) return;
      const [z1, y1] = rim[(i + 1) % rim.length];
      const long = Math.hypot(z1 - z0, y1 - y0);
      const steps = Math.max(1, Math.ceil(long / 0.02));
      for (let k = 0; k < steps; k++) {
        const [a, b] = [k / steps, (k + 1) / steps].map((f): Spot => [z0 + (z1 - z0) * f, y0 + (y1 - y0) * f]);
        const [p, q, s, w] = [place(...a, from), place(...b, from), place(...a, depth + 0.004), place(...b, depth + 0.004)];
        walls.push(...p, ...s, ...q, ...q, ...s, ...w);
      }
    });
  }
  const wall = new BufferGeometry();
  wall.setAttribute('position', new Float32BufferAttribute(walls, 3));
  wall.computeVertexNormals();
  const lining = lit(0x070708, 0.75, 0, 0.25);
  lining.side = DoubleSide;
  add(mergeGeometries([wall, wall.clone().scale(1, 1, -1)]), lining);
  add(mergeGeometries([...Object.values(OPENINGS), FOG.plate].map((hole) => both(patch(hole, hole.depth, faceAt)))), nook);

  /* the glass fills the holes. The driver's window is down */
  const behindTub = (x: number, y: number) => y < 1.08 && x < -1.4; // the tail lamps' holes have a lens of their own
  const pane = skin('cabin', (x, y) => y < 1.4 && !behindTub(x, y));
  const open = skin('cabin', (x, y, _z, t) => y < 1.4 && !behindTub(x, y) && !(t > 0.52 && x > -0.3));
  const glass = new MeshPhysicalMaterial({ map: sheets.map, color: 0x0a0d0e, roughness: 0.06, metalness: 0, transparent: true, depthWrite: false, envMap: env, envMapIntensity: 2.3 });
  glass.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', 'if (texture2D(map, vMapUv).a > 0.5) discard;\ndiffuseColor.a = 0.3;')
      // what it reflects is as bright as on solid glass, however clear the glass is
      .replace('#include <opaque_fragment>', 'diffuseColor.a = clamp(mix(diffuseColor.a, 1.0, max(max(totalSpecular.r, totalSpecular.g), totalSpecular.b) * 1.3), 0.0, 1.0);\noutgoingLight = totalDiffuse + totalSpecular / max(diffuseColor.a, 0.3) * 0.8;\n#include <opaque_fragment>');
  };
  add(mergeGeometries([open, mirror(pane), both(patch(OPENINGS.lamp, 0.001, TUB_AT.front))]), glass).renderOrder = 1;
  const lens = glass.clone(); // less of a mirror than the windows: it has to stay black
  lens.onBeforeCompile = glass.onBeforeCompile;
  lens.envMapIntensity = 0.9;
  add(both(behind(0.001, REAR.on)), lens).renderOrder = 1;

  /** A place on the windscreen, `off` metres in front of it. */
  const onScreen = (z: number, y: number, off = 0) => {
    const { nose } = CABIN.from;
    const e = CABIN.square.nose;
    return V(nose + (read(CABIN.nose, y) - nose) * (1 - (Math.abs(z) / read(CABIN.half, y)) ** e) ** (1 / e) + off, y + off * 0.6, z);
  };
  // black under the glass, from its foot back over the dashboard: the bonnet's skin runs on in there
  const cowl = new PlaneGeometry(1, 1, 28, 3);
  const shelf = cowl.attributes.position;
  for (let i = 0; i < shelf.count; i++) {
    const z = shelf.getX(i) * 1.36;
    const back = 0.5 - shelf.getY(i); // 0 at the glass
    const p = onScreen(z, 1.03 - 0.05 * Math.abs(z / 0.68) ** 3);
    shelf.setXYZ(i, p.x + 0.004 - back * 0.36, p.y - 0.05 * back ** 2, z);
  }
  cowl.computeVertexNormals();
  add(cowl, new MeshLambertMaterial({ color: 0x0b0b0d, side: DoubleSide }));

  /* under and inside */
  const seat = (z: number, x = -0.34) => [
    new CapsuleGeometry(0.11, 0.34, 6, 14).scale(0.62, 1, 2).rotateZ(0.24).translate(x - 0.06, 0.74, z),
    new CapsuleGeometry(0.06, 0.05, 5, 12).scale(0.7, 1, 1.9).rotateZ(0.2).translate(x - 0.16, 1.07, z),
    box(0.46, 0.13, 0.46, x + 0.2, 0.47, z),
  ];
  // the roof's lining ahead of the rear window: without it the hatch's red lip shows through the windscreen
  const header = new BoxGeometry(0.02, 0.057, 0.98, 1, 1, 16).translate(-1.4, 1.387, 0);
  const hem = header.attributes.position;
  for (let i = 0; i < hem.count; i++) hem.setY(i, hem.getY(i) - 0.036 * (hem.getZ(i) / 0.5) ** 2);
  const fittings: BufferGeometry[] = [
    box(2.8, 0.06, 1.05, 0.2, 0.2, 0), // it ends ahead of the rear axle: the bumper there is higher than it
    box(2.0, 0.05, 1.45, -0.2, 0.22, 0),
    ...seat(-0.36),
    ...seat(0.36),
    // the mirror, the back seat and the dashboard
    new CapsuleGeometry(0.029, 0.17, 6, 14).rotateX(Math.PI / 2).scale(0.55, 1, 1).translate(0.2, 1.292, 0),
    limb(V(0.2, 1.3, 0), V(0.25, 1.368, 0), 0.008),
    header,
    new CapsuleGeometry(0.13, 0.96, 5, 12).rotateX(Math.PI / 2).scale(0.7, 2, 1).translate(-1.12, 0.76, 0),
    box(0.4, 0.3, 1.3, 0.62, 0.79, 0),
    box(0.14, 0.05, 0.32, 0.5, 0.955, 0.36),
  ];
  const hanging: BufferGeometry[] = [];
  for (let i = 0; i < 46; i++) {
    const f = i / 46;
    const a = i * 2.4;
    const r = 0.021 * Math.sin(Math.PI * Math.min(1, 0.25 + f)) ** 0.7;
    hanging.push(new BoxGeometry(0.011, 0.016, 0.002).rotateY(a).rotateX(a * 1.7).translate(0.23 + Math.cos(a) * r, 1.255 - f * 0.11, Math.sin(a) * r));
  }
  add(mergeGeometries(hanging), lit('#d9a227', 0.25, 0.85, 3));
  // what is behind the wheels
  for (const axle of [AXLE.front, AXLE.rear]) {
    for (const s of [-1, 1]) fittings.push(axle > 0 ? box(0.9, 0.52, 0.32, axle, 0.43, s * 0.4) : box(0.9, 0.38, 0.32, axle, 0.5, s * 0.4));
  }
  add(mergeGeometries(fittings.map((g) => g.toNonIndexed())), trim);
  const wells: BufferGeometry[] = [];
  for (const axle of [AXLE.front, AXLE.rear]) {
    for (const s of [-1, 1]) wells.push(new CylinderGeometry(AXLE.arch + 0.002, AXLE.arch + 0.002, 0.17, 40, 1, true, -0.1, Math.PI + 0.2).rotateX(Math.PI / 2).rotateZ(Math.PI / 2).translate(axle, AXLE.y, s * 0.72));
  }
  add(mergeGeometries(wells), new MeshStandardMaterial({ color: 0x050505, roughness: 1, side: DoubleSide, envMap: env, envMapIntensity: 0.2 }));

  /* what stands off the body: mirrors, handles, spoiler, aerial, wipers */
  const red: BufferGeometry[] = [];
  const dark: BufferGeometry[] = [];
  const handle = (x: number, y: number) => {
    const z = read(TUB.half, y) + 0.016;
    red.push(new CapsuleGeometry(0.0125, 0.15, 5, 10).rotateZ(Math.PI / 2).scale(1, 1, 0.8).translate(x, y, z));
    dark.push(new SphereGeometry(0.05, 16, 10).scale(1, 0.62, 0.16).translate(x + 0.01, y - 0.004, z - 0.012));
  };
  handle(-0.14, 0.872);
  handle(-0.99, 0.905);
  const shellOf = new SphereGeometry(1, 32, 24);
  const m = shellOf.attributes.position;
  const squared = (v: number) => Math.sign(v) * Math.abs(v) ** 0.62;
  for (let i = 0; i < m.count; i++) m.setXYZ(i, 0.605 + Math.max(-0.045, squared(m.getX(i)) * 0.075), 1.035 + squared(m.getY(i)) * 0.062, 0.885 + squared(m.getZ(i)) * 0.095);
  shellOf.computeVertexNormals();
  red.push(shellOf);
  dark.push(box(0.05, 0.035, 0.16, 0.65, 0.985, 0.79));
  dark.push(new CircleGeometry(0.066, 24).scale(1.25, 0.8, 1).rotateY(-Math.PI / 2).translate(0.5565, 1.035, 0.885));
  const aside = (list: BufferGeometry[]) => mergeGeometries(list.map((g) => g.toNonIndexed()));
  const half = aside(red);
  const turned = (g: BufferGeometry) => {
    const other = g.clone().scale(1, 1, -1);
    // unindexed: swap two corners of each triangle
    for (const name of ['position', 'normal', 'uv']) {
      const a = other.getAttribute(name);
      for (let i = 0; i < a.count; i += 3) for (let k = 0; k < a.itemSize; k++) {
        const v = a.getComponent(i, k);
        a.setComponent(i, k, a.getComponent(i + 1, k));
        a.setComponent(i + 1, k, v);
      }
    }
    return other;
  };
  // the hatch's own lip carries the roof's line on past the glass
  const wing = new BoxGeometry(0.12, 0.03, 1.0, 4, 2, 20);
  const at = wing.attributes.position;
  for (let i = 0; i < at.count; i++) {
    const back = 0.5 - at.getX(i) / 0.12;
    const z = at.getZ(i) / 0.5;
    at.setY(i, at.getY(i) - 0.03 * z * z - 0.008 * back);
    at.setX(i, at.getX(i) + 0.03 * z * z * back);
  }
  wing.computeVertexNormals();
  // and on that a gloss black spoiler: a blade with two ridges, scalloped behind like a bat's wing, and a fin down each side of the glass
  const [deep, broad] = [10, 72];
  const blade: number[] = [];
  const faces: number[] = [];
  for (let c = 0; c <= broad; c++) {
    const z = (c / broad) * 2 - 1;
    const a = Math.abs(z);
    const scallop = a < 0.4 ? 0.028 * (1 - (z / 0.4) ** 2) : 0.045 * (1 - ((a - 0.7) / 0.3) ** 2);
    const [from, to] = [-1.592 + 0.03 * z * z, -1.835 + scallop + 0.02 * z * z];
    const ridge = 0.02 * Math.exp(-(((a - 0.4) / 0.05) ** 2)) + 0.016 * Math.exp(-(((a - 1) / 0.07) ** 2));
    for (const under of [0, 1]) {
      for (let d = 0; d <= deep; d++) {
        const f = d / deep;
        const y = 1.41 - 0.03 * z * z + 0.012 * f * f + ridge * f - under * (0.024 - 0.016 * f);
        blade.push(from + (to - from) * f, y, z * 0.505);
      }
    }
  }
  const row = (deep + 1) * 2;
  for (let c = 0; c < broad; c++) {
    const p = c * row;
    for (let d = 0; d < deep; d++) {
      const [q, u] = [p + d, p + deep + 1 + d];
      faces.push(q, q + row, q + 1, q + 1, q + row, q + row + 1, u, u + 1, u + row, u + 1, u + row + 1, u + row);
    }
    const [q, u] = [p + deep, p + deep + 1 + deep];
    faces.push(q, q + row, u, u, q + row, u + row);
  }
  const winged = new BufferGeometry();
  winged.setAttribute('position', new Float32BufferAttribute(blade, 3));
  winged.setIndex(faces);
  winged.computeVertexNormals();
  const side = new Shape();
  side.moveTo(-1.545, 1.385);
  side.quadraticCurveTo(-1.6, 1.412, -1.838, 1.418);
  side.quadraticCurveTo(-1.74, 1.375, -1.665, 1.278);
  side.quadraticCurveTo(-1.63, 1.268, -1.6, 1.305);
  const fin = new ExtrudeGeometry(side, { depth: 0.02, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.01, bevelSegments: 3, curveSegments: 12 });
  const fins = [-1, 1].map((s) => fin.clone().translate(0, 0, -0.01).applyMatrix4(new Matrix4().makeShear(0, 0, 0, 0, -s * 0.1, 0)).translate(0, 0, s * 0.34 + s * 0.15));
  const lacquer = lit(0x050506, 0.09, 0, 1.5);
  lacquer.side = DoubleSide;
  add(winged, lacquer);
  add(mergeGeometries(fins), lacquer);
  add(mergeGeometries([half, turned(half), wing.translate(-1.555, 1.398, 0).toNonIndexed()]), plain);
  const rest = aside(dark);
  add(mergeGeometries([rest, turned(rest), limb(V(-1.33, 1.44, 0), V(-1.43, 1.59, 0), 0.0055).toNonIndexed(), new CylinderGeometry(0.008, 0.022, 0.035, 14).rotateZ(0.5).translate(-1.327, 1.445, 0).toNonIndexed(), ...[[0.06, 0.56], [-0.56, -0.02]].map(([a, b]) => limb(onScreen(a, 1.035, 0.016), onScreen(b, 1.05, 0.012), 0.006).toNonIndexed())]), trim);

  // the back: a wiper, a brake light under the spoiler, and two big tailpipes on the left
  add(limb(V(-1.845, 1.105, 0), V(-1.778, 1.165, 0.33), 0.0065), trim);
  add(box(0.012, 0.012, 0.3, -1.7, 1.376, 0), new MeshStandardMaterial({ color: 0x300204, emissive: 0xff1208, emissiveIntensity: 1.1, roughness: 0.3, envMap: env }));
  // forged carbon outside: flakes at every angle, with the maker's mark on top. Steel inside
  const flakes = document.createElement('canvas');
  flakes.width = flakes.height = 512;
  const ink = flakes.getContext('2d')!;
  ink.fillStyle = '#0a0a0c';
  ink.fillRect(0, 0, 512, 512);
  let roll = 11;
  const any = () => (roll = (roll * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 620; i++) {
    const tone = 12 + any() ** 2 * 50;
    ink.save();
    ink.translate(any() * 512, any() * 512);
    ink.rotate(any() * 7);
    ink.fillStyle = `rgba(${tone},${tone},${tone + 5},.8)`;
    ink.fillRect(-20, -7, 14 + any() * 34, 6 + any() * 13);
    ink.restore();
  }
  // the sheet goes once round the pipe from its underside; across it is along the pipe
  ink.save();
  ink.translate(256, 92);
  ink.rotate(Math.PI); // to be read from behind
  ink.fillStyle = '#e3141b';
  ink.font = '900 40px "Archivo Variable", Arial, sans-serif';
  ink.textAlign = 'right';
  ink.fillText('≋', -52, 0);
  ink.fillStyle = '#f3f3f3';
  ink.font = '800 23px "Archivo Variable", Arial, sans-serif';
  ink.textAlign = 'left';
  ink.fillText('AKRAPOVIČ', -46, -4);
  ink.restore();
  const carbon = once(new CanvasTexture(flakes));
  carbon.wrapS = RepeatWrapping;
  carbon.offset.x = 0.5; // the middle of the sheet goes on top
  carbon.colorSpace = SRGBColorSpace;
  carbon.anisotropy = 8;
  /** Cut at a slant: the top reaches further back. */
  const pipe = (r: number, from: number, to: number, z: number) => {
    const tube = new CylinderGeometry(r, r, 1, 40, 1, true).rotateY(Math.PI / 2).rotateZ(Math.PI / 2);
    const p = tube.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const end = p.getX(i) < 0;
      p.setXYZ(i, end ? to - p.getY(i) * 0.35 : from, p.getY(i) + 0.316, p.getZ(i) + z);
    }
    tube.computeVertexNormals();
    return tube;
  };
  const places = [-0.475, -0.36];
  const wrap = lit(0xffffff, 0.3, 0, 0.8);
  wrap.map = carbon;
  add(mergeGeometries(places.map((z) => pipe(0.05, -1.8, -1.978, z))), wrap);
  const liner = lit(0x74767a, 0.42, 0.9, 1);
  liner.side = DoubleSide;
  add(mergeGeometries(places.flatMap((z) => [pipe(0.0405, -1.82, -1.965, z), pipe(0.0385, -1.82, -1.964, z)])), liner);
  const edge = lit(0x1b1c1f, 0.4, 0, 1);
  edge.side = DoubleSide;
  add(mergeGeometries(places.map((z) => pipe(0.0475, -1.82, -1.977, z))), edge);
  add(mergeGeometries(places.map((z) => new CircleGeometry(0.04, 28).rotateY(-Math.PI / 2).translate(-1.86, 0.316, z))), new MeshLambertMaterial({ color: 0x020202 }));

  /* the diffuser: a panel set back in the bumper, two bars across it, and upright fins */
  /** A strip across the back, from the middle outwards. Its lower edge can be further in than its upper one.
   * On the left it can stop short, at `left`. */
  const strip = (wide: number, y0: number, y1: number, low: number, high: number, left = wide) => {
    const half = (wide: number) => {
      const sheet = new PlaneGeometry(1, 1, 24, 2);
      const p = sheet.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const f = p.getY(i) + 0.5;
        p.setXYZ(i, ...rearward(wide * (p.getX(i) + 0.5), y0 + (y1 - y0) * f, low + (high - low) * f));
      }
      sheet.computeVertexNormals();
      return sheet.toNonIndexed();
    };
    return mergeGeometries([half(wide), turned(half(left))]);
  };
  const gloss = new MeshPhysicalMaterial({ color: 0x0a0a0c, roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.1, envMap: env, envMapIntensity: 0.9 });
  add(strip(0.575, 0.25, 0.405, 0.075, 0.05), lit(0x08080a, 0.6, 0, 0.6));
  // the bars stop at the last fin on the left: the tailpipes have the space beyond it
  const bay = BUMPER.fins[1];
  add(mergeGeometries([strip(0.56, 0.262, 0.277, 0.006, 0.002, bay), strip(0.56, 0.277, 0.281, 0.002, 0.03, bay), strip(0.552, 0.312, 0.321, 0.034, 0.03, bay), strip(0.552, 0.321, 0.324, 0.03, 0.05, bay)]), lit(0x09090b, 0.62, 0, 0.35));
  const blades = BUMPER.fins.map((z) => {
    const [x] = rearward(z, 0.36);
    const side = new Shape([[0.06, 0.4], [0.004, 0.4], [-0.018, 0.388], [-0.03, 0.36], [-0.026, 0.262], [-0.014, 0.236], [0.004, 0.232], [0.06, 0.25]].map(([dx, y]) => new Vector2(x + dx, y)));
    return new ExtrudeGeometry(side, { depth: 0.008, bevelEnabled: true, bevelSize: 0.0012, bevelThickness: 0.0012, bevelSegments: 1, curveSegments: 1 }).translate(0, 0, z - 0.004);
  });
  add(mergeGeometries([...blades, ...blades.map((blade) => turned(blade))]), gloss);
  // the floor above the road, or you could see through under the bumper
  add(box(0.8, 0.03, 1, -1.42, 0.345, 0), trim);

  // the bonnet's shut lines, one down each side: laid on the skin, wherever it is there
  const above = new Raycaster();
  const skinned = new Mesh(shut, new MeshBasicMaterial({ side: DoubleSide }));
  const seam: Vector3[] = [];
  for (let x = 0.93; x < 1.67; x += 0.03) {
    above.set(V(x, 2, read(SHUT, x)), V(0, -1, 0));
    const [hit] = above.intersectObject(skinned);
    if (hit) seam.push(hit.point);
  }
  const cord = new TubeGeometry(new CatmullRomCurve3(seam), 60, 0.0034, 5).toNonIndexed();
  add(mergeGeometries([cord, turned(cord)]), black);

  /* badges and plates */
  const word = (text: string) => (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    ctx.font = `italic 800 ${h * 0.94}px "Archivo Variable", Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#f1f4f6';
    ctx.fillText(text, w / 2, h * 0.55, w * 0.96);
  };
  const plate = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    ctx.fillStyle = '#eceae2';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#111';
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = '#111';
    ctx.font = `italic 600 ${h * 0.8}px "Cormorant Garamond", serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(look.plate, w / 2, h * 0.5, w * 0.88);
  };
  const stick = (made: ReturnType<typeof badge>, x: number, y: number, z: number, turnBy: number, tilt: number, metal: number) => {
    const material = new MeshStandardMaterial({ map: made.map, transparent: true, alphaTest: 0.3, roughness: metal ? 0.22 : 0.55, metalness: metal, envMap: env, envMapIntensity: metal ? 1.4 : 1 });
    add(made.geometry.rotateX(-tilt).rotateY(turnBy).translate(x, y, z), material);
  };
  const forward = Math.PI / 2;
  const moulding = lit(0x25272b, 0.4, 0, 1.3); // satin: matte, with a soft shine
  /** The VW badge, with its back at x. */
  const roundel = (radius: number, x: number, y: number, turnBy: number, tilt: number) => {
    const { face, back } = emblem(radius);
    for (const [part, material] of [[face, moulding], [back, trim]] as const) add(part.rotateX(-tilt).rotateY(turnBy).translate(x, y, 0), material);
  };
  roundel(0.067, read(TUB.nose, 0.683) + 0.004, 0.683, forward, 0.32);
  /** "GTI" in the slab letters of the real one. */
  const gti = (ctx: CanvasRenderingContext2D, w: number, h: number) => {
    const [top, foot] = [h * 0.1, h * 0.9];
    const thick = h * 0.2;
    ctx.fillStyle = ctx.strokeStyle = '#f3f5f7';
    ctx.lineWidth = thick * 1.25;
    ctx.beginPath();
    ctx.ellipse(w * 0.2, h / 2, w * 0.145, h * 0.29, 0, -0.75, -Math.PI * 2 + 0.55, true);
    ctx.stroke();
    ctx.fillRect(w * 0.2, h * 0.47, w * 0.19, thick * 0.85);
    ctx.fillRect(w * 0.29, h * 0.47, w * 0.075, foot - h * 0.5);
    ctx.fillRect(w * 0.42, top, w * 0.3, thick);
    ctx.fillRect(w * 0.42, top, w * 0.04, thick * 1.9);
    ctx.fillRect(w * 0.68, top, w * 0.04, thick * 1.9);
    ctx.fillRect(w * 0.53, top, w * 0.08, foot - top);
    ctx.fillRect(w * 0.48, foot - thick, w * 0.18, thick);
    ctx.fillRect(w * 0.84, top, w * 0.08, foot - top);
    ctx.fillRect(w * 0.78, top, w * 0.2, thick);
    ctx.fillRect(w * 0.78, foot - thick, w * 0.2, thick);
  };
  // on the driver's side of the grille, turned to follow the nose
  /** A place on the nose, a little off the surface, and which way it faces. */
  const onNose = (t: number, y: number, off: number) => {
    const [[x0, z0], [x, z], [x1, z1]] = [t - 0.03, t, t + 0.03].map((at) => outline(TUB, at, y));
    const out = Math.atan2(z1 - z0, x0 - x1); // 90 degrees is straight ahead
    return { x: x + Math.sin(out) * off, z: z + Math.cos(out) * off, turn: out };
  };
  const g = onNose(ahead(0.325, 0.692), 0.692, 0.002);
  stick(badge(0.104, 0.03, gti), g.x, 0.692, g.z, g.turn, 0.3, 0.9);
  // the cover over the towing eye
  const eye = onNose(ahead(0.45, 0.475), 0.475, 0.0005);
  add(new TorusGeometry(0.027, 0.0014, 6, 32).rotateY(eye.turn).translate(eye.x, 0.475, eye.z), black);
  stick(badge(0.5, 0.112, plate), 2.018, 0.494, 0, forward, 0, 0);
  roundel(0.056, read(TUB.tail, 0.95) - 0.001, 0.95, -forward, 0.36);
  stick(badge(0.1, 0.042, word('GT')), read(TUB.tail, 0.8) - 0.004, 0.8, -0.38, -forward + 0.05, 0.2, 0.9);
  stick(badge(0.12, 0.042, word('TDI')), read(TUB.tail, 0.8) - 0.004, 0.8, 0.38, -forward - 0.05, 0.2, 0.9);
  const sits = Math.min(...[0.495, 0.53, 0.562, 0.6, 0.628].map((y) => rearward(0, y)[0] - pressing(0, y))) + 0.004;
  add(box(0.016, 0.136, 0.526, sits - 0.004, 0.562, 0), gloss); // in a black holder
  stick(badge(0.5, 0.112, plate), sits - 0.0135, 0.564, 0, -forward, 0, 0);

  // the fuel flap, on the right: D for diesel. Laid on the wing, so it follows its curve
  const cover = badge(0.172, 0.172, (ctx, w) => {
    ctx.translate(w / 2, w / 2);
    ctx.beginPath();
    ctx.arc(0, 0, w * 0.485, 0, 7);
    ctx.fillStyle = '#d01016';
    ctx.fill();
    ctx.lineWidth = w * 0.022;
    ctx.strokeStyle = '#3c0306';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, w * 0.4, 0, 7);
    ctx.lineWidth = w * 0.007;
    ctx.strokeStyle = '#f1dcdc';
    ctx.stroke();
    ctx.fillStyle = '#f6f1f0';
    ctx.font = `900 ${w * 0.5}px "Archivo Variable", Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('D', 0, w * 0.03);
  });
  const lid = new PlaneGeometry(0.172, 0.172, 12, 12);
  const spot = lid.attributes.position;
  for (let i = 0; i < spot.count; i++) {
    const [x, y] = [-1.465 + spot.getX(i), 0.91 + spot.getY(i)];
    const out = (x - TUB.from.tail) / (read(TUB.tail, y) - TUB.from.tail);
    spot.setXYZ(i, x, y, flanks(x, y, read(TUB.half, y) * (1 - out ** TUB.square.tail) ** (1 / TUB.square.tail)) + 0.004);
  }
  lid.computeVertexNormals();
  add(lid, new MeshStandardMaterial({ map: cover.map, alphaTest: 0.4, roughness: 0.35, envMap: env, envMapIntensity: 0.8 }));

  /* the wheels */
  const { tyre, rim, cap, dark: barrel, disc, caliper } = wheel();
  const rubber = lit(0x15120f, 0.92, 0, 0.6);
  const alloy = lit(0x09090b, 0.26, 0.1, 1.35);
  const steel = lit(0xb9bec3, 0.3, 0.9, 1.3);
  const iron = lit(0x55585c, 0.42, 0.8, 1);
  const brake = lit(0xd21218, 0.38, 0, 1.2);
  const shade = lit(0x16161a, 0.6, 0.6, 0.5);
  const hubs: { hub: Group; spin: Group; front: boolean; side: number }[] = [];
  for (const [x, front] of [[AXLE.front, true], [AXLE.rear, false]] as const) {
    for (const s of [-1, 1]) {
      const hub = new Group();
      const spin = new Group();
      hub.position.set(x, AXLE.y, s * AXLE.track);
      const turnOut = new Group();
      if (s < 0) turnOut.rotation.y = Math.PI;
      turnOut.add(new Mesh(tyre, rubber), new Mesh(rim, alloy), new Mesh(cap, steel), new Mesh(barrel, shade));
      spin.add(turnOut);
      // ahead of the front axle, behind the rear one
      const still = new Group();
      if (s < 0) still.rotation.y = Math.PI;
      const grip = new Mesh(caliper, brake);
      grip.rotation.z = s * (front ? 1 : -1) > 0 ? 0.35 : Math.PI - 0.35;
      still.add(new Mesh(disc, iron), grip);
      hub.add(spin, still);
      group.add(hub);
      hubs.push({ hub, spin, front, side: s });
    }
  }

  /* the driver and the wheel in front of them */
  const DRIVER = 0.36;
  const dress = (color: string | number, rough: number) => {
    const m = lit(color, rough, 0, 1.5);
    m.emissive = new Color(color).multiplyScalar(0.12); // the cabin is dark: a little of their own light
    return m;
  };
  const driver = makeDriver(look, dress);
  driver.group.position.z = DRIVER;
  body.add(driver.group);
  const wheelAt = new Group();
  wheelAt.position.set(0.25, 0.86, DRIVER);
  wheelAt.rotation.z = -0.42; // the column leans back towards the driver
  const steering = new Mesh(
    mergeGeometries([
      new TorusGeometry(0.172, 0.0145, 10, 40).rotateY(Math.PI / 2),
      box(0.02, 0.035, 0.32, 0.012, 0, 0),
      box(0.02, 0.15, 0.03, 0.012, -0.08, 0),
      new CylinderGeometry(0.052, 0.052, 0.035, 20).rotateZ(Math.PI / 2),
    ]),
    black,
  );
  wheelAt.add(steering);
  body.add(wheelAt);

  tame(group);
  const shiny = new Map<MeshStandardMaterial, number>();
  group.traverse((o) => {
    if (o instanceof Mesh && o.material instanceof MeshStandardMaterial && o.material.envMap) shiny.set(o.material, o.material.envMapIntensity);
  });

  let held = NaN;
  const hands = [V(0, 0, 0), V(0, 0, 0)];
  return {
    group,
    pose(steer, roll, lean, pitch, glance) {
      body.rotation.set(lean, 0, pitch);
      for (const { hub, spin, front } of hubs) {
        if (front) hub.rotation.y = -steer;
        spin.rotation.z = -roll * (front ? 1 : 1.5); // the rears are spinning up
      }
      // the wheel turns further than the hands can follow without crossing, so they slide round it
      const turn = clamp(steer * 2.1, -1.35, 1.35);
      steering.rotation.x = steer * 3.2;
      driver.head.rotation.set(-lean * 0.8, glance - clamp(steer * 1.25, -0.8, 0.95), 0.02 + 0.012 * Math.sin(roll * 0.21));
      driver.crown.rotation.set(0.022 * Math.sin(roll * 0.17), 0, 0.02 * Math.sin(roll * 0.26)); // the road shakes it
      if (Math.abs(turn - held) < 0.004) return;
      held = turn;
      hands.forEach((hand, i) => {
        const a = (i ? 1 : -1) * 1.25 + turn;
        hand.set(-0.012, Math.cos(a) * 0.172, Math.sin(a) * 0.172).applyAxisAngle(V(0, 0, 1), wheelAt.rotation.z);
        hand.add(V(wheelAt.position.x, wheelAt.position.y, 0));
      });
      driver.hold(hands);
    },
    rear: [V(AXLE.rear, 0.05, -AXLE.track), V(AXLE.rear, 0.05, AXLE.track)],
    lamps: [V(1.73, 0.705, -0.66), V(1.73, 0.705, 0.66)],
    fogs: [-1, 1].map((s) => {
      const [x, y, z] = into(...FOG.bulb, 0);
      return V(x, y, z * s);
    }),
    tails: [-1, 1].map((s) => {
      const [x, y, z] = REAR.place(0.23, 0.94, -0.02);
      return V(x, y, z * s);
    }),
    mirror(next, strength) {
      shiny.forEach((shine, material) => {
        material.envMap = next;
        material.envMapIntensity = shine * strength;
      });
    },
  };
}
