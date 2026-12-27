/**
 * The opening's timeline: PJ's Polo, chased down a forest road until it slides, time slows, and the camera goes
 * through a drop of water into the rain. The shots follow a clip by Tushar (see the README).
 *
 * The first few seconds play by themselves. From the resting frame on, scrolling is the clock. `moment()` turns
 * "seconds played" and "how far scrolled" into everything the picture needs, and nothing here knows about three.js,
 * so the tests can read it.
 *
 * The car stays put and the road streams past it. Places are in scene units with the car in the middle: it travels
 * towards -z, its right is +x, y is up, and the chase camera is at +z.
 */

/** Scene units in a metre, for the car and everything around it. */
export const SCALE = 1.7;
export const GRAVITY = 9.8 * SCALE;
/** Units a second: about 90 km/h. */
export const SPEED = 43;
/** The road repeats after this many units. */
export const LOOP = 150;

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const ease = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

export type Place = [number, number, number];

/** A smooth way through a few values, given when each one is due. */
function through(keys: [number, ...number[]][], at: number): number[] {
  const last = keys.length - 1;
  if (at <= keys[0][0]) return keys[0].slice(1);
  if (at >= keys[last][0]) return keys[last].slice(1);
  let i = 0;
  while (at > keys[i + 1][0]) i++;
  const [a, b] = [keys[i], keys[i + 1]];
  const w = b[0] - a[0];
  const s = (at - a[0]) / w;
  const slope = (k: number, n: number) => (k <= 0 || k >= last ? 0 : (keys[k + 1][n] - keys[k - 1][n]) / (keys[k + 1][0] - keys[k - 1][0]));
  return a.slice(1).map((_, n) => {
    const [m0, m1] = [slope(i, n + 1) * w, slope(i + 1, n + 1) * w];
    return (2 * s ** 3 - 3 * s * s + 1) * a[n + 1] + (s ** 3 - 2 * s * s + s) * m0 + (3 * s * s - 2 * s ** 3) * b[n + 1] + (s ** 3 - s * s) * m1;
  });
}

/* ---------- the part that plays by itself ---------- */

/** Time slows between these two, down to this rate. */
const SLOW = { from: 3.25, to: 3.95, rate: 0.045 };
/** The resting frame: from here on the visitor scrolls. */
export const PLAY = 4.5;
/** When the page's words come in. */
export const SPEAK = 3.8;
/** After it, time still creeps on by this much in all. */
const CREEP = 0.1;

/** Seconds on the car's own clock, after `play` seconds of watching. */
export function clock(play: number): number {
  const t = clamp(play, 0, PLAY);
  const width = SLOW.to - SLOW.from;
  const k = clamp((t - SLOW.from) / width);
  const eased = Math.max(0, t - SLOW.to) + width * (k ** 3 - k ** 4 / 2); // the integral of a smoothstep
  const rest = Math.max(0, play - PLAY);
  return t + (SLOW.rate - 1) * eased + CREEP * (1 - Math.exp((-rest * SLOW.rate) / CREEP));
}
/** The car's clock at the resting frame. */
export const REST = clock(PLAY);

/* ---------- the part that is scrolled ---------- */

/** Shares of the scrolled part: into the drop, through it, the cut to the front, and the dark at the end. */
export const THROUGH = 0.52;
export const FRONT = 0.73;
const DARK = { from: 0.91, to: 0.985 };

export const DROP = { x: -1.1, y: 1.5, z: 4.3, radius: 0.17 };
/** From the drop to the camera, on the way in. */
export const WAY: Place = (() => {
  const way = [0.2, 0.05, 1];
  const long = Math.hypot(...way);
  return way.map((v) => v / long) as Place;
})();

export type Scene = 'dry' | 'rain';

export interface Moment {
  scene: Scene;
  /** The car's clock, for whatever flies through the air. */
  now: number;
  /** How far along the road the car is. */
  run: number;
  /** How much the road bends to the right (1 / radius), and how far it has turned so far. */
  bend: number;
  turned: number;
  /** Where the nose points, in radians to the right of the way it travels. */
  yaw: number;
  /** The front wheels' lock; + is to the right. */
  steer: number;
  /** How far the wheels have turned. */
  roll: number;
  lean: number;
  pitch: number;
  /** The feeling of speed, 0 to 1. */
  rush: number;
  /** How far the sun has come out, 0 to 1. */
  gold: number;
  /** How much everything but the drop is out of focus, 0 to 1, and how far away what is sharp is. */
  blur: number;
  focus: number;
  /** 0 to 1: how much of the frame the drop's own picture has taken over. */
  filled: number;
  /** 0 to 1: from the scene around it to the rain, in the drop's picture. */
  turnedOver: number;
  /** How dark the picture is, 0 to 1. */
  dark: number;
  /** 1 leaves room for the page's words beside the car. */
  aside: number;
  /** How far the driver looks round, in radians to the left. */
  glance: number;
  /** The camera looks back at the car's nose. */
  front: boolean;
  camera: { pos: Place; look: Place; roll: number };
}

const CHASE: [number, ...number[]][] = [
  // when, then the camera's place and where it looks
  [0, 0.25, 2.55, 10.2, 0, 1.35, -5],
  [0.9, 0.9, 2.35, 11.4, 0.5, 1.4, -5],
  [1.9, 2.3, 2.05, 13.6, 1.7, 1.45, -5],
  [2.9, 2.5, 1.85, 14.3, 1.6, 1.5, -5],
  [3.6, 2.1, 1.7, 13.6, 1.1, 1.55, -4],
  [PLAY, 1.6, 1.6, 12.6, 0.5, 1.6, -3],
];
const YAW: [number, number][] = [[0, 0.02], [0.45, 0.06], [1, 0.42], [1.55, 0.66], [2.2, 0.98], [3, 1.08], [PLAY, 1.06]];
const BEND: [number, number][] = [[0, 0.001], [0.5, 0.004], [1.6, 0.021], [2.6, 0.027], [PLAY, 0.027]];
const HEADING = (() => {
  // the road's bend added up along the way, once: a table that `turned` reads
  const out = [0];
  for (let i = 1; i <= 90; i++) out.push(out[i - 1] + through(BEND, (i - 0.5) * (PLAY / 90))[0] * SPEED * (clock((i * PLAY) / 90) - clock(((i - 1) * PLAY) / 90)));
  return out;
})();

/** The rain's bend: gentler, so that more of the road shows. */
const RAIN = { bend: 0.017, front: 0.006 };

const wheels = (run: number) => run / (0.302 * SCALE);

/**
 * `play` is the seconds since the film began (it goes on counting after the resting frame), `share` how far through
 * the car's part the visitor has scrolled, `time` the page's own clock, which the rain runs on. `tall` screens keep further back.
 */
export function moment(play: number, share: number, time: number, tall = false): Moment {
  const s = clamp(share);
  return s < THROUGH ? dry(play, s, tall) : rain(s, time, tall);
}
/** How much further back the camera is on a tall screen, and how much of its sideways moves are left there: the car needs the whole width. */
const TALL = { back: 1.16, aside: 0.42 };

function dry(play: number, s: number, tall: boolean): Moment {
  const back = tall ? TALL.back : 1;
  const wide = tall ? TALL.aside : 1;
  const t = Math.min(play, PLAY);
  const now = clock(play) + 0.03 * s;
  const run = SPEED * now;
  const rush = 1 - ease(SLOW.from, SLOW.to - 0.15, t);
  const i = (t / PLAY) * 90;
  const heading = HEADING[Math.min(90, Math.floor(i))] + (HEADING[Math.min(90, Math.ceil(i))] - HEADING[Math.min(90, Math.floor(i))]) * (i % 1);

  const [x, y, z, lx, ly, lz] = through(CHASE, t);
  const shake = rush * 0.035;
  const pos: Place = [x * wide + Math.sin(t * 23) * shake, y + Math.sin(t * 31 + 1) * shake, z * back];
  const look: Place = [lx * wide, ly + Math.sin(t * 27) * shake, lz];
  // the way in: over to the drop, then straight at it, as fast as it grows
  const over = ease(0, 0.24, s);
  const near = 2.7 * (((DROP.radius * 1.28) / 2.7) ** clamp((s - 0.2) / (THROUGH - 0.2)));
  const target: Place = [DROP.x, DROP.y, DROP.z];
  const beside = target.map((v, n) => v + WAY[n] * near) as Place;
  const beyond = target.map((v, n) => v - WAY[n] * 2) as Place;
  const camera = { pos: pos.map((v, n) => v + (beside[n] - v) * over) as Place, look: look.map((v, n) => v + (beyond[n] - v) * over) as Place, roll: 0 };
  return {
    scene: 'dry',
    now,
    run,
    bend: through(BEND, t)[0],
    turned: heading,
    yaw: through(YAW, t)[0] + 0.02 * Math.sin(t * 5) * rush,
    steer: 0.12 * ease(0.2, 0.7, t) - 0.62 * ease(0.8, 2, t) + 0.05 * Math.sin(now * 6),
    roll: wheels(run),
    lean: -0.055 * ease(0.6, 1.8, t) + 0.006 * Math.sin(now * 19),
    pitch: 0.008 * Math.sin(now * 15),
    rush,
    gold: ease(3.05, 3.6, t),
    blur: ease(0.03, 0.2, s),
    focus: Math.hypot(...camera.pos.map((v, n) => v - (s > 0 ? target[n] * over + [0, 1, 2.5][n] * (1 - over) : [0, 1, 2.5][n]))),
    filled: ease(THROUGH - 0.13, THROUGH - 0.01, s),
    turnedOver: ease(0.3, 0.39, s),
    dark: 0,
    aside: ease(SPEAK - 0.5, PLAY, t) * (1 - ease(0.05, 0.24, s)),
    glance: 0,
    front: false,
    camera,
  };
}

/** The first picture in the rain, which the drop shows while the camera is still on its way in. */
export const inDrop = (time: number, tall = false): Moment => rain(THROUGH, time, tall);

function rain(s: number, time: number, tall: boolean): Moment {
  const back = tall ? TALL.back : 1;
  const wide = tall ? TALL.aside : 1;
  const run = SPEED * time;
  const front = s >= FRONT;
  const p = front ? clamp((s - FRONT) / (1 - FRONT)) : (s - THROUGH) / (FRONT - THROUGH);
  const away = ease(0, 0.85, p);
  const shake = 0.02;
  const camera = front
    ? { pos: [2.4 - 1.1 * p, 1.75 + 0.45 * p, (-11.4 + 6 * p) * back] as Place, look: [0.1 + 0.25 * p, 1.35 + 0.2 * p, 0] as Place, roll: 0 }
    : { pos: [(1.6 + 1.1 * away) * wide, 1.7, (8.4 + 5 * away) * back] as Place, look: [(0.2 + 1.2 * away) * wide, 1.3 + 0.1 * away, -3 * away] as Place, roll: Math.PI * (1 - ease(0.06, 0.62, p)) };
  camera.pos[0] += Math.sin(time * 21) * shake;
  camera.pos[1] += Math.sin(time * 29 + 1) * shake;
  const bend = front ? RAIN.front : RAIN.bend;
  return {
    scene: 'rain',
    now: time,
    run,
    bend,
    turned: bend * run,
    yaw: front ? 0.5 + 0.03 * Math.sin(time * 1.3) : 0.95 + 0.05 * Math.sin(time * 1.1),
    steer: (front ? -0.14 : -0.5) + 0.05 * Math.sin(time * 2.3),
    roll: wheels(run),
    lean: -0.05 + 0.006 * Math.sin(time * 19),
    pitch: 0.008 * Math.sin(time * 15),
    rush: front ? 0.45 : 0.85 * ease(0, 0.16, p),
    gold: 0,
    blur: 0,
    focus: 10,
    filled: 1,
    turnedOver: 1,
    dark: ease(DARK.from, DARK.to, s),
    aside: front ? 1 : ease(0.6, 1, p),
    // a look at the camera as it comes close
    glance: front ? 0.2 * ease(0.18, 0.4, p) : 0,
    front,
    camera,
  };
}
