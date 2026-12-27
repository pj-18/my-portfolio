/**
 * PJ's car, a 2016 Volkswagen Polo GT TDI in Flash Red, with PJ at the wheel. All of it is made here, no model
 * file: the body is a skin stretched over a few measured curves, and its lamps, grille and shut lines are painted on.
 *
 * Everything is in metres. x runs from the tail (−1.985) to the nose (+1.985), y is up from the road, and z is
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
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  Mesh,
  MeshLambertMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  NoColorSpace,
  PlaneGeometry,
  Quaternion,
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

/** How the driver looks: see `driver` in site.config.ts. */
export interface Driver {
  hair: string;
  skin: string;
  shirt: string;
  /** The frames' colour, or null for no glasses. */
  glasses: string | null;
  beard: boolean;
  /** What the number plates say. */
  plate: string;
}

export interface Polo {
  group: Group;
  /** All in radians: the front wheels' lock (+ is to the right), how far the wheels have rolled, and the lean. */
  pose(steer: number, roll: number, lean: number, pitch: number): void;
  /** Where the rear wheels touch the ground, and the lamps, in metres. */
  rear: Vector3[];
  lamps: Vector3[];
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
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const ease = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/* ---------- the shape ---------- */

/**
 * One half of the body as seen from above, at some height: a line along the door, and a rounded corner
 * (a superellipse) at each end. `nose`, `tail` and `half` say how far it reaches at that height.
 */
interface Hull {
  nose: Curve;
  tail: Curve;
  half: Curve;
  /** Where the corners start, and how square each one is. */
  from: { nose: number; tail: number };
  square: { nose: number; tail: number };
}

/** From the bumpers and sills up to the bonnet and the windows' lower edge. */
const TUB: Hull = {
  nose: [[0.15, 1.88], [0.24, 1.955], [0.36, 1.985], [0.5, 1.978], [0.585, 1.97], [0.63, 1.935], [0.7, 1.905], [0.78, 1.84]],
  tail: [[0.15, -1.87], [0.26, -1.955], [0.42, -1.985], [0.62, -1.965], [0.7, -1.93], [0.86, -1.9], [1.0, -1.85], [1.1, -1.79]],
  half: [[0.15, 0.775], [0.24, 0.812], [0.45, 0.832], [0.6, 0.841], [0.78, 0.834], [0.92, 0.81], [1.08, 0.765]],
  from: { nose: 0.5, tail: -0.6 },
  square: { nose: 3.3, tail: 4 },
};
/** The windows and pillars, up to the roof. */
const CABIN: Hull = {
  nose: [[0.86, 1.13], [0.95, 1.01], [1.1, 0.79], [1.25, 0.55], [1.35, 0.36], [1.42, 0.2]],
  tail: [[0.86, -1.88], [1.05, -1.8], [1.2, -1.72], [1.33, -1.63], [1.42, -1.55]],
  half: [[0.86, 0.8], [0.95, 0.785], [1.08, 0.752], [1.22, 0.684], [1.34, 0.612], [1.42, 0.565]],
  from: { nose: -0.2, tail: -0.5 },
  square: { nose: 4.6, tail: 4.6 },
};
const BONNET: Curve = [[0.6, 0.97], [0.9, 0.998], [1.02, 0.992], [1.15, 0.968], [1.4, 0.912], [1.6, 0.858], [1.75, 0.803], [1.86, 0.742]];
const ROOF: Curve = [[-1.6, 1.4], [-1.3, 1.437], [-0.9, 1.462], [-0.5, 1.469], [-0.15, 1.455], [0.1, 1.42], [0.3, 1.372]];
/** The body's upper edge: the bonnet's side, then the foot of the windows. */
const EDGE: Curve = [[-1.8, 1.088], [-1.1, 1.066], [-0.3, 1.006], [0.5, 0.968], [0.85, 0.955], [1.2, 0.913], [1.5, 0.845], [1.7, 0.788], [1.86, 0.742]];
/** The line pressed into the flanks, from the headlamps to the tail lamps. */
const CREASE: Curve = [[-1.7, 0.945], [-1, 0.94], [0, 0.915], [0.8, 0.88], [1.2, 0.83], [1.5, 0.765], [1.86, 0.65]];

/** A point on a hull. `t` runs 0 at the nose's centre, 1 to 2 along the doors, 3 at the tail's centre. */
function outline(hull: Hull, t: number, y: number, inset = 0): [number, number] {
  const half = read(hull.half, y) - inset;
  const { nose, tail } = hull.from;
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
    length.push(length[i - 1] + Math.hypot(x - px, z - pz));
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

/** The sheet the body is painted on: the hull's side unrolled, the tub above and the cabin below. Both halves share it. */
const SHEET = { tub: { at: 0, y0: 0.13, y1: 1.2, middle: 0.5 }, cabin: { at: 0.5, y0: 0.84, y1: 1.54, middle: 1.1 } };
const COUNT = 168;
/** Rows from the body's upper edge to the middle of the bonnet or the roof. */
const LID = 14;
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
  return {
    side(x: number, y: number): Spot {
      let t = 1 + (x - nose) / (tail - nose);
      if (x > nose) t = lie((x - nose) / (read(hull.nose, y) - nose), hull.square.nose);
      if (x < tail) t = 3 - lie((x - tail) / (read(hull.tail, y) - tail), hull.square.tail);
      return [across(part, t), down(part, y)];
    },
    front: (z: number, y: number): Spot => [across(part, turn(z / read(hull.half, y), hull.square.nose)), down(part, y)],
    back: (z: number, y: number): Spot => [across(part, 3 - turn(z / read(hull.half, y), hull.square.tail)), down(part, y)],
  };
};
const TUB_AT = spotter('tub');
const CABIN_AT = spotter('cabin');

/** The right half of a hull and the lid on top of it, as one skin. `keep` can leave pieces out. */
function skin(part: 'tub' | 'cabin', keep: (x: number, y: number, z: number, t: number, lid: boolean) => boolean = () => true): BufferGeometry {
  const hull = part === 'tub' ? TUB : CABIN;
  const tub = part === 'tub';
  const list = COLUMNS[part];
  const position: number[] = [];
  const uv: number[] = [];
  const turn: number[] = [];
  let rows = 0;
  list.forEach((t, c) => {
    const [ax] = outline(hull, t, tub ? 0.7 : 1.4);
    // where this column starts and ends, with a row on each side of the crease so that it stays sharp
    const top = tub ? read(EDGE, ax) : read(ROOF, ax) - 0.05 * ease(0, 0.4, outline(hull, t, 1.4)[1]);
    const round = tub ? 0.045 - 0.022 * ease(1.5, 1.8, ax) : 0.05;
    const stops: [number, number][] = tub
      ? [[0.15, 0], [0.5, 9], [read(CREASE, ax) - 0.008, 9], [read(CREASE, ax) + 0.008, 1], [top - round, 3], [top, 7]]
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
      if (tub) {
        const flank = ease(1.62, 1.3, x) * ease(-1.75, -1.5, x) * ease(0.6, 0.75, z);
        const under = read(CREASE, x) - y;
        z += 0.011 * flank * ease(-0.008, 0.008, under) * ease(0.32, 0.02, under);
        // the doors are scooped out low down, and the arches stand a little proud
        z -= 0.02 * ease(-0.95, -0.6, x) * ease(0.82, 0.5, x) * Math.exp(-(((y - 0.46) / 0.075) ** 2));
        for (const axle of [AXLE.front, AXLE.rear]) z += 0.016 * flank * Math.exp(-(((Math.hypot(x - axle, y - AXLE.y) - AXLE.arch) / 0.04) ** 2));
      }
      position.push(x, y, z);
      uv.push(c / COUNT, 1 - down(part, y));
      turn.push(t);
      edge = [x, y, z];
    }
    // the lid: from the edge in to the middle, following the bonnet's or the roof's own curve
    const spine = tub ? (t < 1.5 ? 1.5 - 0.75 * ease(0.2, 1, t) : -1.2) : clamp(edge[0], -1.15, -0.15);
    const line = tub ? BONNET : ROOF;
    const lift = read(line, edge[0]) - edge[1];
    for (let k = 1; k <= LID; k++) {
      const f = k / LID;
      const x = edge[0] + (spine - edge[0]) * f;
      const y = tub && t > 1.5 ? edge[1] : read(line, x) - lift * (1 - f) ** 2.4;
      position.push(x, y, edge[2] * (1 - f));
      uv.push(c / COUNT, 1 - down(part, edge[1] + 0.055 * f));
      turn.push(t);
    }
    rows = heights.length + LID;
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

/** Paints three sheets at once: colour (with holes for the windows and arches), finish, and what glows. */
function paintwork(size: number) {
  const make = () => {
    const el = document.createElement('canvas');
    el.width = size;
    el.height = size / 2;
    const ctx = el.getContext('2d')!;
    ctx.lineJoin = ctx.lineCap = 'round';
    return { el, ctx };
  };
  const colour = make();
  const finish = make();
  const glow = make();
  const W = size;
  const H = size / 2;
  const metre = (H * 0.5) / (SHEET.tub.y1 - SHEET.tub.y0); // pixels in a metre of the tub's height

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

  for (const ctx of [colour.ctx, finish.ctx, glow.ctx]) {
    ctx.fillStyle = ctx === colour.ctx ? FLASH_RED : ctx === finish.ctx ? tone(PAINT) : '#000';
    ctx.fillRect(0, 0, W, H);
  }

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
  fill(low(0.205, 0.82, -0.95), '#0b0a0a', PLASTIC);

  /* the nose */
  const grille = [front(0, 0.714), front(0.3, 0.712), front(0.49, 0.704), front(0.495, 0.652), front(0.3, 0.634), front(0, 0.63)];
  comb(grille, front, [0, 0.636], [0.49, 0.714], 0.05);
  // under the honeycomb: a red line, a chrome one, and black
  line([front(0, 0.6365), front(0.3, 0.6405), front(0.486, 0.657)], '#060607', GLOSS, 0.012);
  line([front(0, 0.649), front(0.3, 0.653), front(0.484, 0.6695)], '#c3101a', GLOSS, 0.0055);
  line([front(0, 0.643), front(0.3, 0.647), front(0.484, 0.6635)], '#f1f3f5', CHROME, 0.0055);
  // the GTI bumper: a wide honeycomb mouth, and a vent at each corner with the fog lamp in it. The red between is a strut
  line([front(0, 0.41), front(0.5, 0.41), front(0.56, 0.417)], '#050505', PLASTIC, 0.008);
  comb([front(0, 0.39), front(0.43, 0.39), front(0.475, 0.38), front(0.63, 0.278), front(0.54, 0.25), front(0, 0.242)], front, [0, 0.242], [0.63, 0.39], 0.056);
  fill([front(0.53, 0.41), front(0.6, 0.431), front(0.67, 0.453), front(0.715, 0.465), front(0.735, 0.457), front(0.744, 0.43), front(0.744, 0.345), front(0.734, 0.314), front(0.7, 0.298), front(0.665, 0.315)], '#070708', GLOSS, 0.003);
  comb([front(0.625, 0.352), front(0.665, 0.37), front(0.736, 0.387), front(0.738, 0.345), front(0.729, 0.32), front(0.7, 0.307)], front, [0.62, 0.307], [0.74, 0.387], 0.038);
  const fog: Spot[] = [front(0.628, 0.427), front(0.69, 0.447), front(0.726, 0.45), front(0.73, 0.405), front(0.7, 0.385), front(0.655, 0.387)];
  fill(fog, '#8e959b', CHROME);
  fill(disc(front, 0.685, 0.418, 0.02), '#c9ced2', [1, 0.08, 1]);
  light(disc(front, 0.685, 0.418, 0.017), 'rgb(92,84,70)', 0.01);
  // the black splitter, which shows at the corners
  fill([front(0, 0.164), front(0.5, 0.172), front(0.68, 0.226), side(1.55, 0.25), side(1.48, 0.25), side(1.46, 0.13), front(0, 0.13)], '#0b0b0c', PLASTIC);
  // where the plate sits, and the headlamp washers' openings
  line([front(0, 0.612), front(0.315, 0.61), front(0.325, 0.6), front(0.325, 0.485), front(0, 0.485)], '#7d060c', PAINT, 0.0045);
  fill([front(0.7, 0.605), front(0.735, 0.612), front(0.741, 0.565), front(0.709, 0.555)], '#040405', PLASTIC, 0.003);

  // the headlamps, "Golf style": smoked black inside, two projectors, and round each a bright tick with a red line in it.
  // `lamp` finds a place in one: 0 at the grille to 1 round the corner, and how high it is
  const lamp = (s: number, y: number): Spot => (s <= 0.6 ? front(0.49 + (s / 0.6) * 0.21, y) : side(1.6 - ((s - 0.6) / 0.4) * 0.135, y));
  const path = (points: [number, number][]) => points.map(([s, y]) => lamp(s, y));
  /** A band as wide as `wide` along a path, for things that also glow. */
  const band = (points: [number, number][], wide: number, color: string, how: Finish, shine?: string, blur = 0) => {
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
  fill(path([[0, 0.704], [0.25, 0.716], [0.5, 0.732], [0.75, 0.752], [0.92, 0.768], [0.99, 0.768], [1, 0.752], [0.93, 0.7], [0.85, 0.648], [0.7, 0.632], [0.45, 0.619], [0.25, 0.619], [0.1, 0.636], [0, 0.655]]), '#08090b', GLOSS, 0.004);
  // a dotted pattern in the black, under and between the lights
  for (let s = 0.14; s < 0.84; s += 0.022) fill(disc(lamp, s, 0.63 + Math.max(0, s - 0.45) * 0.028, 0.0015, 0.0042), '#5d656d', CHROME);
  for (const [s, y, wide] of [[0.27, 0.69, 0.06], [0.7, 0.716, 0.074]] as const) {
    // the chrome hood over each, the projector, and the lens in it
    band([[s - wide * 1.6, y + 0.012], [s - wide * 0.9, y + 0.022 + wide * 0.08], [s + wide * 1.5, y + 0.026 + wide * 0.08]], 0.007, '#aeb6bd', CHROME);
    fill(disc(lamp, s, y, 0.021 + wide * 0.06, wide), '#30353a', CHROME);
    fill(disc(lamp, s, y, 0.016 + wide * 0.06, wide * 0.78), '#0b0e12', [1, 0.04, 0.6]);
    fill(disc(lamp, s - wide * 0.2, y + 0.006, 0.006, wide * 0.26), '#c5d3de', [1, 0.05, 0]);
  }
  light(disc(lamp, 0.7, 0.716, 0.013, 0.04), 'rgb(214,228,255)', 0.012);
  const ticks: [number, number][][] = [[[0.03, 0.648], [0.2, 0.642], [0.36, 0.643], [0.41, 0.656], [0.5, 0.718]], [[0.45, 0.644], [0.62, 0.65], [0.81, 0.662], [0.86, 0.676], [0.955, 0.75]]];
  for (const tick of ticks) {
    band(tick.map(([s, y], i) => [s - (i > 2 ? 0.032 : 0.004), y + (i > 2 ? 0.002 : 0.0105)]), 0.0055, '#d3101a', GLOSS, 'rgb(120,4,8)');
    band(tick, 0.0105, '#f4f8fc', CHROME, 'rgb(226,236,255)', 0.012);
  }

  /* shut lines */
  gap([side(0.8, 0.95), side(0.79, 0.8), side(0.76, 0.55), side(0.7, 0.3), side(0.66, 0.21)]);
  gap([side(-0.3, 1.0), side(-0.285, 0.7), side(-0.28, 0.21)]);
  gap([side(-1.17, 1.06), side(-1.13, 0.9), side(-1.02, 0.7), side(-0.93, 0.52), side(-0.9, 0.3), side(-0.86, 0.21)]);
  gap([side(0.72, 0.235), side(-0.88, 0.235)]);
  // where the bumpers join the wings, and the bonnet's edge
  gap([side(1.53, 0.665), side(1.45, 0.65), side(1.36, 0.6)]);
  gap([side(-1.62, 0.62), side(-1.74, 0.72), back(0.7, 0.735), back(0, 0.735)]);
  gap([back(0.512, 0.79), back(0.52, 0.735)]);
  const flap = Array.from({ length: 25 }, (_, i): Spot => side(-1.47 + Math.cos((i / 12) * Math.PI) * 0.075, 0.9 + Math.sin((i / 12) * Math.PI) * 0.072));
  line(flap, '#5e0408', PAINT, 0.004);

  /* the tail */
  const tail: Spot[] = [back(0.47, 0.985), back(0.55, 1.03), side(-1.78, 1.04), side(-1.61, 1.03), side(-1.575, 0.97), side(-1.66, 0.81), back(0.7, 0.775), back(0.52, 0.775)];
  fill(tail, '#5a0408', GLOSS, 0.004);
  fill([back(0.53, 0.95), back(0.6, 0.985), back(0.72, 0.985), back(0.72, 0.86), back(0.55, 0.85)], '#a80d12', GLOSS);
  // fine ribs in the red, and a dark line round the lamp
  for (let y = 0.862; y < 0.93; y += 0.011) line([back(0.625, y), back(0.71, y)], '#7a070b', GLOSS, 0.003);
  line([...tail, tail[0]], '#200204', PLASTIC, 0.005);
  fill([back(0.54, 0.83), back(0.71, 0.835), back(0.71, 0.795), back(0.545, 0.795)], '#b9a9a6', GLOSS);
  light([back(0.54, 0.945), back(0.61, 0.975), back(0.71, 0.975), back(0.71, 0.935), back(0.62, 0.935), back(0.61, 0.87), back(0.555, 0.865)], 'rgb(255,16,8)', 0.02);
  fill([back(0, 0.655), back(0.3, 0.655), back(0.33, 0.5), back(0, 0.5)], '#1a0305', PLASTIC);
  fill([back(0, 0.33), back(0.5, 0.33), back(0.62, 0.26), back(0.6, 0.14), back(0, 0.14)], '#0b0b0b', PLASTIC);
  fill([back(0.56, 0.4), back(0.72, 0.405), back(0.72, 0.375), back(0.56, 0.37)], '#8c0a0e', GLOSS);
  // the bumper's fold, and ribs in the black below it
  line([back(0, 0.462), back(0.45, 0.462), back(0.66, 0.475)], '#7d060c', PAINT, 0.005);
  line([back(0, 0.335), back(0.5, 0.335), back(0.625, 0.262)], '#7d060c', PAINT, 0.005);
  for (const z of [0.1, 0.22, 0.34]) line([back(z, 0.3), back(z * 1.04, 0.16)], '#1d1d20', GLOSS, 0.008);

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
  const windows: Spot[] = [
    [0.79, 0.972], [0.64, 1.075], [0.45, 1.2], [0.28, 1.29], [0.05, 1.352], [-0.3, 1.39], [-0.7, 1.392], [-1.03, 1.37],
    [-1.14, 1.29], [-1.3, 1.175], [-1.24, 1.115], [-1.16, 1.074], [-0.7, 1.036], [-0.3, 1.012], [0.4, 0.978],
  ].map(([x, y]) => glassSide(x, y));
  fill(windows, '#070708', GLOSS, 0.012);
  const screen: Spot[] = [[0, 1.354], [0.2, 1.345], [0.4, 1.318], [0.49, 1.3], [0.55, 1.21], [0.61, 1.08], [0.65, 0.95], [0.655, 0.87], [0, 0.87]].map(([z, y]) => CABIN_AT.front(z, y));
  fill(screen, '#070708', GLOSS, 0.008);
  const rear: Spot[] = [CABIN_AT.back(0, 1.375), CABIN_AT.back(0.42, 1.37), CABIN_AT.back(0.5, 1.34), CABIN_AT.back(0.6, 1.13), CABIN_AT.back(0.58, 1.095), CABIN_AT.back(0, 1.085)];
  fill(rear, '#070708', GLOSS, 0.008);
  const at = (list: [number, number][]) => list.map(([x, y]) => glassSide(x, y));
  // front door, rear door, and the small fixed pane behind it
  cut(at([[0.69, 0.998], [0.6, 1.068], [0.41, 1.19], [0.23, 1.278], [0, 1.338], [-0.24, 1.37], [-0.235, 1.025], [0.35, 0.998]]));
  cut(at([[-0.345, 1.372], [-0.7, 1.372], [-0.985, 1.352], [-1.08, 1.27], [-1.125, 1.105], [-0.75, 1.06], [-0.345, 1.032]]));
  cut(at([[-1.125, 1.265], [-1.262, 1.172], [-1.215, 1.125], [-1.16, 1.112]]));
  cut([[0, 1.33], [0.2, 1.321], [0.39, 1.294], [0.462, 1.275], [0.522, 1.19], [0.58, 1.075], [0.618, 0.975], [0, 0.972]].map(([z, y]) => CABIN_AT.front(z, y)));
  cut([CABIN_AT.back(0, 1.345), CABIN_AT.back(0.4, 1.34), CABIN_AT.back(0.46, 1.32), CABIN_AT.back(0.555, 1.14), CABIN_AT.back(0, 1.115)]);

  const texture = ({ el }: { el: HTMLCanvasElement }, space: typeof SRGBColorSpace | typeof NoColorSpace) => {
    const t = new CanvasTexture(el);
    t.colorSpace = space;
    t.anisotropy = 8;
    return t;
  };
  return { map: texture(colour, SRGBColorSpace), finish: texture(finish, NoColorSpace), glow: texture(glow, SRGBColorSpace) };
}

/** A small flat badge or plate. */
function badge(width: number, height: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void) {
  const el = document.createElement('canvas');
  el.width = 512;
  el.height = Math.round((512 * height) / width);
  draw(el.getContext('2d')!, el.width, el.height);
  const map = new CanvasTexture(el);
  map.colorSpace = SRGBColorSpace;
  map.anisotropy = 8;
  return { geometry: new PlaneGeometry(width, height), map };
}

/* ---------- the parts that aren't skin ---------- */

const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new BoxGeometry(w, h, d).translate(x, y, z);
const V = (x: number, y: number, z: number) => new Vector3(x, y, z);
/** A limb: a capsule from one point to another. */
const limb = (from: Vector3, to: Vector3, r: number) => {
  const way = to.clone().sub(from);
  const middle = from.clone().add(to).multiplyScalar(0.5);
  return new CapsuleGeometry(r, way.length(), 5, 12).applyQuaternion(new Quaternion().setFromUnitVectors(V(0, 1, 0), way.normalize())).translate(middle.x, middle.y, middle.z);
};

function wheel(): { tyre: BufferGeometry; rim: BufferGeometry; dark: BufferGeometry } {
  // turned around z, with the outer face towards +z
  const lathe = (points: [number, number][]) => new LatheGeometry(points.map(([r, z]) => new Vector2(r, z)), 48).rotateX(Math.PI / 2);
  const tyre = lathe([[0.196, -0.092], [0.25, -0.1], [0.288, -0.094], [0.302, -0.07], [0.302, 0.07], [0.288, 0.094], [0.25, 0.1], [0.215, 0.096], [0.196, 0.088]]);
  const spokes: BufferGeometry[] = [];
  for (let i = 0; i < 10; i++) {
    const spoke = new BoxGeometry(0.152, 0.021, 0.022, 4, 1, 1);
    const at = spoke.attributes.position;
    for (let j = 0; j < at.count; j++) {
      const f = at.getX(j) / 0.152 + 0.5; // 0 at the hub
      at.setY(j, at.getY(j) * (0.85 + 0.75 * f * f));
      at.setZ(j, at.getZ(j) + 0.03 - 0.028 * (1 - f) ** 2);
    }
    spokes.push(spoke.translate(0.113, 0, 0.044).rotateZ((i / 5) * Math.PI));
  }
  const rim = mergeGeometries([
    ...spokes,
    lathe([[0.186, 0.062], [0.186, 0.086], [0.196, 0.094], [0.205, 0.09], [0.206, 0.08]]),
    new CylinderGeometry(0.046, 0.05, 0.03, 24).rotateX(Math.PI / 2).translate(0, 0, 0.058),
  ]);
  const dark = mergeGeometries([
    lathe([[0.19, 0.07], [0.188, -0.09]]),
    new CircleGeometry(0.19, 32).translate(0, 0, -0.03),
    new CylinderGeometry(0.115, 0.115, 0.02, 32).rotateX(Math.PI / 2).translate(0, 0, 0.005),
  ]);
  return { tyre, rim, dark };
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
    limb(V(-0.26, 0.95, 0), V(-0.25, 1.01, 0), 0.066),
  ]), shirt));

  const head = new Group();
  head.position.set(-0.235, 1.115, 0);
  // a face that looks along +x: a skull, a jaw, ears, a nose
  const flesh = mergeGeometries([
    new SphereGeometry(0.1, 32, 24).scale(1.02, 1.1, 0.84).translate(0, 0.055, 0),
    new SphereGeometry(0.078, 28, 20).scale(1, 0.98, 0.86).translate(0.022, -0.018, 0),
    new CapsuleGeometry(0.052, 0.1, 6, 16).translate(-0.022, -0.09, 0),
    ...[-1, 1].map((s) => new SphereGeometry(0.024, 14, 10).scale(0.85, 1.25, 0.45).translate(-0.004, 0.03, s * 0.087)),
    new SphereGeometry(0.0165, 14, 10).scale(1.05, 1.5, 0.85).translate(0.104, 0.027, 0),
  ]);
  head.add(new Mesh(flesh, skinTone));

  /** Part of a shell a little outside the head, for whatever grows on it. */
  const grown = (shell: BufferGeometry, keep: (x: number, y: number, z: number) => boolean) => {
    const at = shell.attributes.position;
    const index = shell.index!;
    const kept: number[] = [];
    for (let i = 0; i < index.count; i += 3) {
      const tri = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      const m = [0, 1, 2].map((axis) => tri.reduce((sum, v) => sum + at.getComponent(v, axis), 0) / 3);
      if (keep(m[0], m[1], m[2])) kept.push(...tri);
    }
    shell.setIndex(kept);
    return shell;
  };
  /** More of it on top, combed back in strands. */
  const quiff = (shell: BufferGeometry) => {
    const at = shell.attributes.position;
    for (let i = 0; i < at.count; i++) {
      const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)];
      const top = ease(0.09, 0.165, y);
      const strand = 0.0022 * Math.sin(z * 330 + x * 40) + 0.0016 * Math.sin(z * 170 - x * 60);
      at.setXYZ(i, x + 0.012 * top * ease(-0.05, 0.08, x), y + top * (0.013 + 0.012 * ease(-0.02, 0.07, x) + strand), z);
    }
    shell.computeVertexNormals();
    return shell;
  };
  const hair = [
    // swept back off the forehead, short at the sides
    grown(quiff(new SphereGeometry(0.107, 112, 84).scale(1.03, 1.12, 0.87).translate(-0.004, 0.061, 0)), (x, y, z) => y > 0.108 + 0.012 * Math.sin(z * 38 + 1) + (x > 0.05 ? 0.008 : 0) || (x < 0.012 && y > 0.03) || (x < -0.045 && y > -0.03)),
    ...[-1, 1].map((s) => new CapsuleGeometry(0.0052, 0.028, 3, 8).rotateX(Math.PI / 2).rotateY(s * -0.24).translate(0.0985, 0.077, s * 0.036)),
  ];
  if (look.beard) {
    hair.push(
      grown(new SphereGeometry(0.0835, 112, 84).scale(1.02, 1.02, 0.9).translate(0.0215, -0.019, 0), (x, y, z) => (y < 0.002 - 0.35 * Math.max(0, x - 0.055) || (x < 0.045 && y < 0.045)) && x > -0.03 && !(x > 0.09 && Math.abs(z) < 0.024 && y > -0.024 && y < -0.006)),
      new CapsuleGeometry(0.0058, 0.036, 3, 10).rotateX(Math.PI / 2).translate(0.1035, 0.0005, 0),
    );
  }
  head.add(new Mesh(mergeGeometries(hair.map((g) => g.toNonIndexed())), hairTone));
  const eyes = mergeGeometries([-1, 1].map((s) => new SphereGeometry(0.0085, 12, 10).scale(0.6, 1, 1).translate(0.0965, 0.053, s * 0.034)));
  head.add(new Mesh(eyes, dress(0x120c0a, 0.2)));
  head.add(new Mesh(new CapsuleGeometry(0.0042, 0.024, 3, 8).rotateX(Math.PI / 2).translate(0.1025, -0.0145, 0), dress(new Color(look.skin).multiply(new Color('#c9807a')).getHex(), 0.5)));
  if (look.glasses) {
    const frame = (s: number) => {
      const points = Array.from({ length: 20 }, (_, i) => {
        const a = (i / 20) * Math.PI * 2;
        const r = (v: number) => Math.sign(v) * Math.abs(v) ** 0.72;
        return V(0.112 - 0.0042 * (r(Math.cos(a)) + 0.6) ** 2, 0.051 + r(Math.sin(a)) * 0.0195, s * (0.0375 + r(Math.cos(a)) * 0.0245));
      });
      return new TubeGeometry(new CatmullRomCurve3(points, true), 48, 0.0032, 6, true);
    };
    const wire = mergeGeometries([
      frame(-1), frame(1),
      limb(V(0.1125, 0.057, -0.0135), V(0.1125, 0.057, 0.0135), 0.0028),
      ...[-1, 1].map((s) => limb(V(0.104, 0.057, s * 0.062), V(-0.002, 0.05, s * 0.0905), 0.0026)),
    ].map((g) => g.toNonIndexed()));
    head.add(new Mesh(wire, dress(look.glasses, 0.3)));
    const panes = mergeGeometries([-1, 1].map((s) => new CircleGeometry(0.0215, 24).scale(1.1, 0.88, 1).rotateY(Math.PI / 2).translate(0.1105, 0.051, s * 0.0375)));
    head.add(new Mesh(panes, new MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.16, roughness: 0.02, envMap: shirt.envMap, envMapIntensity: 1.6, side: DoubleSide, depthWrite: false })));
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
  const tub = skin('tub', (_x, _y, _z, t, lid) => !lid || t < 0.962);
  const shell = mergeGeometries([both(tub), both(skin('cabin'))]);
  add(shell, paint);
  add(shell, inside);

  /* the glass fills the holes. The driver's window is down */
  const pane = skin('cabin', (_, y) => y < 1.4);
  const open = skin('cabin', (x, y, _z, t) => y < 1.4 && !(t > 0.52 && x > -0.3));
  const glass = new MeshPhysicalMaterial({ map: sheets.map, color: 0x0a0d0e, roughness: 0.06, metalness: 0, transparent: true, depthWrite: false, envMap: env, envMapIntensity: 2.3 });
  glass.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', 'if (texture2D(map, vMapUv).a > 0.5) discard;\ndiffuseColor.a = 0.3;')
      // what it reflects is as bright as on solid glass, however clear the glass is
      .replace('#include <opaque_fragment>', 'diffuseColor.a = clamp(mix(diffuseColor.a, 1.0, max(max(totalSpecular.r, totalSpecular.g), totalSpecular.b) * 1.3), 0.0, 1.0);\noutgoingLight = totalDiffuse + totalSpecular / max(diffuseColor.a, 0.3) * 0.8;\n#include <opaque_fragment>');
  };
  add(mergeGeometries([open, mirror(pane)]), glass).renderOrder = 1;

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
  const fittings: BufferGeometry[] = [
    box(3.3, 0.06, 1.05, -0.05, 0.2, 0),
    box(2.0, 0.05, 1.45, -0.2, 0.22, 0),
    ...seat(-0.36),
    ...seat(0.36),
    // the mirror, the back seat and the dashboard
    new SphereGeometry(1, 20, 12).scale(0.02, 0.034, 0.12).translate(0.2, 1.262, 0),
    limb(V(0.2, 1.27, 0), V(0.24, 1.34, 0), 0.008),
    new CapsuleGeometry(0.13, 0.96, 5, 12).rotateX(Math.PI / 2).scale(0.7, 2, 1).translate(-1.12, 0.76, 0),
    box(0.4, 0.3, 1.3, 0.62, 0.79, 0),
    box(0.14, 0.05, 0.32, 0.5, 0.955, 0.36),
  ];
  const hanging: BufferGeometry[] = [];
  for (let i = 0; i < 46; i++) {
    const f = i / 46;
    const a = i * 2.4;
    const r = 0.021 * Math.sin(Math.PI * Math.min(1, 0.25 + f)) ** 0.7;
    hanging.push(new BoxGeometry(0.011, 0.016, 0.002).rotateY(a).rotateX(a * 1.7).translate(0.23 + Math.cos(a) * r, 1.225 - f * 0.11, Math.sin(a) * r));
  }
  add(mergeGeometries(hanging), lit('#d9a227', 0.25, 0.85, 3));
  // what is behind the wheels
  for (const axle of [AXLE.front, AXLE.rear]) {
    for (const s of [-1, 1]) fittings.push(box(0.9, 0.52, 0.32, axle, 0.43, s * 0.4));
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
  // the roof spoiler: the roof's own line, carried on past the glass
  const wing = new BoxGeometry(0.2, 0.03, 1.02, 4, 2, 20);
  const at = wing.attributes.position;
  for (let i = 0; i < at.count; i++) {
    const back = 0.5 - at.getX(i) / 0.2;
    const z = at.getZ(i) / 0.51;
    at.setY(i, at.getY(i) * (1 - back * 0.6) - 0.03 * z * z - 0.018 * back);
    at.setX(i, at.getX(i) + 0.05 * z * z * back);
  }
  wing.computeVertexNormals();
  add(mergeGeometries([half, turned(half), wing.translate(-1.6, 1.392, 0).toNonIndexed()]), plain);
  const rest = aside(dark);
  add(mergeGeometries([rest, turned(rest), limb(V(-1.33, 1.43, 0), V(-1.39, 1.57, 0), 0.004).toNonIndexed(), ...[[0.06, 0.56], [-0.56, -0.02]].map(([a, b]) => limb(onScreen(a, 1.035, 0.016), onScreen(b, 1.05, 0.012), 0.006).toNonIndexed())]), trim);

  // the back: a wiper, a brake light under the spoiler, and two tailpipes on the left
  add(limb(V(-1.845, 1.105, 0), V(-1.778, 1.165, 0.33), 0.0065), trim);
  add(box(0.012, 0.014, 0.3, -1.697, 1.376, 0), new MeshStandardMaterial({ color: 0x300204, emissive: 0xff1208, emissiveIntensity: 1.1, roughness: 0.3, envMap: env }));
  const pipes = [-0.47, -0.395].map((z) => new CylinderGeometry(0.031, 0.031, 0.13, 28, 1, true).rotateZ(Math.PI / 2).translate(-1.93, 0.2, z));
  const chrome = lit(0xdfe3e6, 0.16, 1, 1.4);
  chrome.side = DoubleSide;
  add(mergeGeometries(pipes), chrome);

  // the bonnet's shut line, laid in a groove's place: the third row in from the edge
  const rows = tub.attributes.position.count / (COUNT + 1);
  const seam: Vector3[] = [];
  for (let c = 0; c <= COUNT; c++) {
    const p = new Vector3().fromBufferAttribute(tub.attributes.position, (c + 1) * rows - LID);
    if (p.x > 0.98) seam.push(p);
  }
  const cord = new TubeGeometry(new CatmullRomCurve3(seam), 80, 0.0036, 5).toNonIndexed();
  add(mergeGeometries([cord, turned(cord)]), black);

  /* badges and plates */
  const roundel = (ctx: CanvasRenderingContext2D, w: number) => {
    ctx.translate(w / 2, w / 2);
    ctx.fillStyle = '#060607'; // matte black: the letters only stand out by catching a little more light
    ctx.beginPath();
    ctx.arc(0, 0, w * 0.48, 0, 7);
    ctx.fill();
    ctx.strokeStyle = '#3d3f44';
    ctx.lineWidth = w * 0.062;
    ctx.lineJoin = 'miter';
    ctx.beginPath();
    ctx.arc(0, 0, w * 0.445, 0, 7);
    ctx.stroke();
    ctx.beginPath();
    for (const [i, [x, y]] of ([[-0.165, -0.4], [0, -0.05], [0.165, -0.4]] as const).entries()) ctx[i ? 'lineTo' : 'moveTo'](x * w, y * w);
    ctx.stroke();
    ctx.beginPath();
    for (const [i, [x, y]] of ([[-0.37, -0.23], [-0.175, 0.36], [0, 0.03], [0.175, 0.36], [0.37, -0.23]] as const).entries()) ctx[i ? 'lineTo' : 'moveTo'](x * w, y * w);
    ctx.stroke();
  };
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
    ctx.font = `800 ${h * 0.62}px "Archivo Variable", Arial, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(look.plate, w / 2, h * 0.5, w * 0.88);
  };
  const stick = (made: ReturnType<typeof badge>, x: number, y: number, z: number, turnBy: number, tilt: number, metal: number, matte = false) => {
    const material = new MeshStandardMaterial({ map: made.map, transparent: true, alphaTest: 0.3, roughness: matte ? 0.85 : metal ? 0.22 : 0.55, metalness: metal, envMap: env, envMapIntensity: metal ? 1.4 : 1 });
    add(made.geometry.rotateX(-tilt).rotateY(turnBy).translate(x, y, z), material);
  };
  const ahead = Math.PI / 2;
  stick(badge(0.14, 0.14, roundel), read(TUB.nose, 0.673) + 0.018, 0.675, 0, ahead, 0.5, 0, true);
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
  const g = onNose(0.15, 0.683, 0.014);
  stick(badge(0.116, 0.034, gti), g.x, 0.683, g.z, g.turn, 0.5, 0.9);
  // the cover over the towing eye
  const eye = onNose(0.29, 0.505, 0.0005);
  add(new TorusGeometry(0.027, 0.0014, 6, 32).rotateY(eye.turn).translate(eye.x, 0.505, eye.z), black);
  stick(badge(0.5, 0.112, plate), read(TUB.nose, 0.55) + 0.014, 0.55, 0, ahead, 0.12, 0);
  stick(badge(0.115, 0.115, roundel), read(TUB.tail, 0.95) - 0.012, 0.95, 0, -ahead, 0.36, 0, true);
  stick(badge(0.1, 0.042, word('GT')), read(TUB.tail, 0.8) - 0.004, 0.8, -0.38, -ahead + 0.05, 0.2, 0.9);
  stick(badge(0.12, 0.042, word('TDI')), read(TUB.tail, 0.8) - 0.004, 0.8, 0.38, -ahead - 0.05, 0.2, 0.9);
  stick(badge(0.5, 0.112, plate), read(TUB.tail, 0.575) - 0.014, 0.575, 0, -ahead, 0, 0);

  /* the wheels */
  const { tyre, rim, dark: barrel } = wheel();
  const rubber = lit(0x15120f, 0.92, 0, 0.6);
  const alloy = lit(0xd4d8dc, 0.36, 0.75, 1.5);
  const shade = lit(0x16161a, 0.6, 0.6, 0.5);
  const hubs: { hub: Group; spin: Group; front: boolean; side: number }[] = [];
  for (const [x, front] of [[AXLE.front, true], [AXLE.rear, false]] as const) {
    for (const s of [-1, 1]) {
      const hub = new Group();
      const spin = new Group();
      hub.position.set(x, AXLE.y, s * AXLE.track);
      const turnOut = new Group();
      if (s < 0) turnOut.rotation.y = Math.PI;
      turnOut.add(new Mesh(tyre, rubber), new Mesh(rim, alloy), new Mesh(barrel, shade));
      spin.add(turnOut);
      hub.add(spin);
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
    pose(steer, roll, lean, pitch) {
      body.rotation.set(lean, 0, pitch);
      for (const { hub, spin, front } of hubs) {
        if (front) hub.rotation.y = -steer;
        spin.rotation.z = -roll * (front ? 1 : 1.5); // the rears are spinning up
      }
      // the wheel turns further than the hands can follow without crossing, so they slide round it
      const turn = clamp(steer * 2.1, -1.35, 1.35);
      steering.rotation.x = steer * 3.2;
      driver.head.rotation.set(-lean * 0.8, -clamp(steer * 1.25, -0.8, 0.95), 0.04);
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
    lamps: [V(1.62, 0.712, -0.715), V(1.62, 0.712, 0.715)],
    tails: [V(-1.93, 0.92, -0.66), V(-1.93, 0.92, 0.66)],
    mirror(next, strength) {
      shiny.forEach((shine, material) => {
        material.envMap = next;
        material.envMapIntensity = shine * strength;
      });
    },
  };
}
