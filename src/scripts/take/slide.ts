/**
 * The slide, as a function of how far the visitor has scrolled through it and nothing else: scrolling is the
 * clock, so stopping stops the car, and scrolling back runs it backwards. No three.js here, so the tests can
 * read it. Places are in scene units around the spot where the car ends up; y is up and the camera is at +z.
 */

/** Scene units in a metre, for the car and everything around it. */
export const SCALE = 1.7;
export const GRAVITY = 9.8 * SCALE;

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const ease = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/* ---------- time ---------- */

/** Full speed until the first moment, slow motion from the second. The rates are seconds per whole slide. */
const SLOW = { from: 0.24, to: 0.43, fast: 5, slow: 0.42 };

/** Seconds on the car's own clock. */
export function clock(p: number): number {
  const width = SLOW.to - SLOW.from;
  const t = clamp((p - SLOW.from) / width);
  const eased = Math.max(0, p - SLOW.to) + width * (t ** 3 - t ** 4 / 2); // the integral of a smoothstep
  return SLOW.fast * p + (SLOW.slow - SLOW.fast) * eased;
}
export const LAST = clock(1);

/* ---------- the track: straight at the camera, then a left-hand bend ---------- */

const RADIUS = 16;
/** Where the car is in the bend at the end, and where the bend straightens out. */
const END = 0.84;
const OUT = 1.45;
const CENTRE = { x: RADIUS * Math.cos(END), z: -RADIUS * Math.sin(END) };

/** The point `s` along the track (0 is where the bend begins) and `side` to the left of its middle. */
export function along(s: number, side = 0): { x: number; z: number; heading: number } {
  const heading = clamp(s / RADIUS, 0, OUT);
  const rest = s < 0 ? s : Math.max(0, s - OUT * RADIUS);
  const r = RADIUS - side;
  return {
    x: CENTRE.x - r * Math.cos(heading) + Math.sin(heading) * rest,
    z: CENTRE.z + r * Math.sin(heading) + Math.cos(heading) * rest,
    heading,
  };
}

/** The other way round: how far along the track a place is, and how far to the left of its middle. */
export function near(x: number, z: number): { s: number; side: number } {
  const dx = x - CENTRE.x;
  const dz = z - CENTRE.z;
  if (dz <= 0 && dx < 0) return { s: dz, side: dx + RADIUS };
  const angle = Math.atan2(dz, -dx);
  if (angle >= 0 && angle <= OUT) return { s: angle * RADIUS, side: RADIUS - Math.hypot(dx, dz) };
  const end = along(OUT * RADIUS);
  const [ax, az] = [x - end.x, z - end.z];
  return { s: OUT * RADIUS + ax * Math.sin(OUT) + az * Math.cos(OUT), side: ax * Math.cos(OUT) - az * Math.sin(OUT) };
}

/* ---------- the car on it ---------- */

/** Units a second. */
export const SPEED = 21;

export interface Slide {
  x: number;
  z: number;
  /** Which way it travels, from +z towards +x. */
  heading: number;
  /** Which way the nose points, the same way round. In a slide that is further into the bend. */
  nose: number;
  /** The front wheels' lock; + is to the right, against the slide. */
  steer: number;
  /** How far the wheels have turned. */
  roll: number;
  lean: number;
  pitch: number;
}

/** The car at a moment on its own clock. */
export function slideAt(time: number): Slide {
  const s = END * RADIUS + SPEED * (time - LAST);
  const { x, z, heading } = along(s, -0.35 * ease(-10, 8, s));
  const drift = 0.12 + 0.62 * ease(-17, 3, s) + 0.035 * Math.sin(time * 5.2);
  return {
    x,
    z,
    heading,
    nose: heading + drift,
    steer: 0.62 * ease(-13, 2, s) + 0.05 * Math.sin(time * 6.1),
    roll: (SPEED * time) / (0.302 * SCALE),
    lean: 0.062 * ease(-14, 0, s) + 0.006 * Math.sin(time * 17),
    pitch: 0.007 * Math.sin(time * 13),
  };
}

/** The car when the visitor is `p` (0 to 1) through the drift. */
export const slide = (p: number): Slide => slideAt(clock(clamp(p)));

/* ---------- the drop the camera leaves through ---------- */

/** The moment it fills the picture, and the sets change behind it. */
export const THROUGH = 0.9;
export const DROP = { radius: 0.36 };

/** Where the drop hangs: it is falling too, but by then time hardly moves. */
export function drop(p: number): { x: number; y: number; z: number } {
  const t = clock(clamp(p)) - clock(THROUGH);
  return { x: 1.7 + 1.6 * t, y: 2 - 0.9 * t - (GRAVITY / 2) * t * t * 0.6, z: 2.3 + 1.4 * t };
}
