/**
 * The camera's path. Time `u` is "chapter index + how far through that chapter", so 2.5 is the
 * middle of the third chapter. Between keys the camera follows a smooth curve.
 */
import { Vector3 } from 'three';

export interface Key {
  u: number;
  pos: Vector3;
  look: Vector3;
  /** How far along the thread the light has travelled (control-point index). */
  head: number;
}

export interface Pose {
  pos: Vector3;
  look: Vector3;
  head: number;
}

const hermite = (a: number, b: number, ma: number, mb: number, s: number) => {
  const s2 = s * s;
  const s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * a + (s3 - 2 * s2 + s) * ma + (-2 * s3 + 3 * s2) * b + (s3 - s2) * mb;
};

export class Track {
  private keys: Key[];

  constructor(keys: Key[]) {
    this.keys = [...keys].sort((a, b) => a.u - b.u);
  }

  at(u: number, out: Pose): Pose {
    const { keys } = this;
    let i = 0;
    while (i < keys.length - 2 && u > keys[i + 1].u) i++;
    const a = keys[i];
    const b = keys[Math.min(i + 1, keys.length - 1)];
    const width = b.u - a.u;
    const s = width > 0 ? Math.min(1, Math.max(0, (u - a.u) / width)) : 0;
    const before = keys[i - 1] ?? a;
    const after = keys[i + 2] ?? b;
    for (const which of ['pos', 'look'] as const) {
      for (const axis of ['x', 'y', 'z'] as const) {
        const slopeA = a === before && a === b ? 0 : (b[which][axis] - before[which][axis]) / (b.u - before.u || 1);
        const slopeB = (after[which][axis] - a[which][axis]) / (after.u - a.u || 1);
        out[which][axis] = hermite(a[which][axis], b[which][axis], slopeA * width, slopeB * width, s);
      }
    }
    out.head = a.head + (b.head - a.head) * s;
    return out;
  }
}
