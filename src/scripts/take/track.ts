/**
 * The camera's path. Time `u` is "chapter index + how far through that chapter", so 2.5 is the
 * middle of the third chapter. Between keys the camera follows a smooth curve; a key marked `cut`
 * starts a new shot, so the camera jumps there instead of gliding (hidden by the flash in main.ts).
 */
import { Vector3 } from 'three';

export interface Key {
  u: number;
  pos: Vector3;
  look: Vector3;
  /** How far along the thread the light has travelled (control-point index). */
  head: number;
  cut?: boolean;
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
  private shots: Key[][] = [];

  constructor(keys: Key[]) {
    for (const key of [...keys].sort((a, b) => a.u - b.u)) {
      if (key.cut || this.shots.length === 0) this.shots.push([]);
      this.shots[this.shots.length - 1].push(key);
    }
  }

  at(u: number, out: Pose): Pose {
    let shot = this.shots[0];
    for (const next of this.shots) if (u >= next[0].u) shot = next;
    let i = 0;
    while (i < shot.length - 2 && u > shot[i + 1].u) i++;
    const a = shot[i];
    const b = shot[Math.min(i + 1, shot.length - 1)];
    const width = b.u - a.u;
    const s = width > 0 ? Math.min(1, Math.max(0, (u - a.u) / width)) : 0;
    const before = shot[i - 1] ?? a;
    const after = shot[i + 2] ?? b;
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
